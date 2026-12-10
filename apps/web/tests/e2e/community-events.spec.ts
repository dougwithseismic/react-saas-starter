import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, type Route, test } from "@playwright/test";
import {
  type AdminCommunity,
  type AdminCommunityEvent,
  type AdminEventTickets,
  type CommunityEvent,
  type CommunityEventInput,
  type CommunityOverview,
  type CommunityPreferences,
  type CommunityPreferencesInput,
  communityAddress,
  communityHref,
  communityPageSlug,
  defaultTicketSettings,
  type RsvpChoice,
  type RsvpState,
  type SitePage,
  siteTemplate,
  templateContent,
} from "@repo/contracts";
import { cancelledApiFetch } from "./page-errors";
import { stubShell } from "./shell";

// The community's events (PRD 102, part B), against a stubbed API that
// keeps members' answers. A member finds an event on the month's calendar
// (an agenda on a phone), answers going and gets the meeting's link when
// the doors open; a full event puts them on its waitlist with their place;
// a past one links its replay. Their settings turn event emails off and
// give them a calendar address. An admin adds an event, sees who answered
// and turns a recording into a lesson. Who may see what, the waitlist's
// order, reminders, emails, calendar files and the audit are tested
// against a database in apps/server.
//
// Part E: a member answers every date of a weekly series and reads a past
// event's notes; an admin adds a series, changes a date and the ones after
// it (sending only what changed) and cancels the rest of a series, all
// in Admin → Events (PRD 147), where community events moved.
//
// PRD 147 part B1: an admin sets an event for anyone's tickets on its
// Tickets tab (a wrong one says what's wrong before anything is sent), and
// People lists each ticket. Part C1: People shows who came in at the door
// and by whom, makes the door staff link, and filters the list in the
// address with the CSV export taking the same filters.
const base = "/community";
const hour = 3_600_000;
const day = 24 * hour;

type Person = { id: string; name: string; role: "user" | "admin" };
const ana: Person = { id: "u_ana", name: "Ana Reyes", role: "user" };
const admin: Person = { id: "u_grace", name: "Grace Hopper", role: "admin" };

const general = {
  id: "space_general",
  slug: "general",
  name: "General",
  emoji: "💬",
};

const headerPage = siteTemplate.find((page) => page.slug === "site-header");
const communityPage = siteTemplate.find(
  (page) => page.slug === communityPageSlug,
);

type Plan = {
  id: string;
  title: string;
  description: string;
  startsAt: string;
  endsAt: string;
  place: "online" | "in_person";
  address: string | null;
  meeting: boolean;
  stream: string | null;
  capacity: number | null;
  replay: { title: string; href: string } | null;
  cancelled: boolean;
  recap?: CommunityEvent["recap"];
  series?: CommunityEvent["series"];
};

/** Events and the answers to them, kept as members change them. */
class FakeEvents {
  who: Person = ana;
  /** Whether the doors are open: the meeting's link shows to who's going. */
  doorsOpen = false;
  answers = new Map<string, { userId: string; state: RsvpState }[]>();
  rsvps: { id: string; choice: RsvpChoice; forSeries?: true }[] = [];
  feeds: boolean[] = [];
  preferences: CommunityPreferences = {
    path: base,
    readOnly: false,
    email: {
      digest: "weekly",
      mentionEmails: true,
      replyEmails: true,
      eventEmails: true,
      messageEmails: true,
    },
    spaces: [{ ...general, app: "mentions", email: "mentions" }],
    sending: true,
    suppressed: false,
  };
  preferenceSaves: CommunityPreferencesInput[] = [];
  plans: Plan[];

  constructor(now = Date.now()) {
    const at = (offset: number) => new Date(now + offset).toISOString();
    this.plans = [
      {
        id: "0b7c2f4e-1a2b-4c3d-8e9f-000000000001",
        title: "Monthly members' call",
        description: "What's new, then **your questions**.",
        startsAt: at(2 * day),
        endsAt: at(2 * day + hour),
        place: "online",
        address: null,
        meeting: true,
        stream: null,
        capacity: null,
        replay: null,
        cancelled: false,
      },
      {
        id: "0b7c2f4e-1a2b-4c3d-8e9f-000000000002",
        title: "Pricing workshop",
        description: "Small group, bring your pricing page.",
        startsAt: at(3 * day),
        endsAt: at(3 * day + 2 * hour),
        place: "in_person",
        address: "12 Harbour Street, Leith",
        meeting: false,
        stream: null,
        capacity: 1,
        replay: null,
        cancelled: false,
      },
      {
        id: "0b7c2f4e-1a2b-4c3d-8e9f-000000000003",
        title: "Launch week retro",
        description: "",
        startsAt: at(-10 * day),
        endsAt: at(-10 * day + hour),
        place: "online",
        address: null,
        meeting: true,
        stream: null,
        capacity: null,
        replay: {
          title: "Replay: Launch week retro",
          href: "/courses/growth/replay-launch-week-retro",
        },
        cancelled: false,
        recap: {
          notes: "We went through the launch week numbers.",
          chatSummary: "Most questions were about **pricing**.",
        },
      },
      ...[5, 12].map((days, index) => ({
        id: `0b7c2f4e-1a2b-4c3d-8e9f-00000000001${index}`,
        title: "Office hours",
        description: "Bring a question.",
        startsAt: at(days * day),
        endsAt: at(days * day + 45 * 60_000),
        place: "online" as const,
        address: null,
        // No meeting link yet: the admin adds one.
        meeting: false,
        stream: null,
        capacity: null,
        replay: null,
        cancelled: false,
        series: {
          id: "series_office_hours",
          every: "weekly" as const,
          label: "Every week on Thursday",
          until: null,
          rsvp: null,
        },
      })),
    ];
    // Someone else already took the workshop's one place.
    this.answers.set("0b7c2f4e-1a2b-4c3d-8e9f-000000000002", [
      { userId: "u_bo", state: "going" },
    ]);
  }

  listOf(id: string) {
    const list = this.answers.get(id) ?? [];
    this.answers.set(id, list);
    return list;
  }

  view(plan: Plan): CommunityEvent {
    const list = this.listOf(plan.id);
    const mine = list.find((each) => each.userId === this.who.id);
    const waiting = list.filter((each) => each.state === "waitlist");
    const now = Date.now();
    const status = plan.cancelled
      ? "cancelled"
      : now < Date.parse(plan.startsAt)
        ? "upcoming"
        : now < Date.parse(plan.endsAt)
          ? "live"
          : "ended";
    const insider = mine?.state === "going";
    return {
      id: plan.id,
      space: general,
      audience: "space",
      slug: null,
      summary: "",
      doorsOpenAt: null,
      venue: null,
      hosts: [],
      agenda: [],
      faqs: [],
      refundPolicy: "",
      category: "",
      tags: [],
      title: plan.title,
      description: plan.description,
      cover: null,
      startsAt: plan.startsAt,
      endsAt: plan.endsAt,
      timeZone: "Europe/London",
      status,
      place: plan.place,
      address: plan.address,
      online:
        plan.place === "online"
          ? {
              opensAt: new Date(
                Date.parse(plan.startsAt) - 15 * 60_000,
              ).toISOString(),
              meeting: plan.meeting,
              join:
                plan.meeting && insider && this.doorsOpen
                  ? "https://meet.example.test/members-call"
                  : null,
              stream: plan.stream,
            }
          : null,
      host: { id: admin.id, name: admin.name, image: null },
      capacity: plan.capacity,
      going: list.filter((each) => each.state === "going").length,
      maybe: list.filter((each) => each.state === "maybe").length,
      waitlist: waiting.length,
      rsvp: mine?.state ?? null,
      position:
        mine?.state === "waitlist"
          ? waiting.findIndex((each) => each.userId === this.who.id) + 1
          : null,
      canRsvp: status === "upcoming" || status === "live",
      replay: plan.replay,
      recap: status === "ended" ? (plan.recap ?? null) : null,
      series: plan.series ?? null,
      href: communityHref.event(base, plan.id),
    };
  }

  /** Every date of the series still to come, and the series' own answer. */
  answerSeries(id: string, choice: RsvpChoice) {
    const plan = this.plans.find((each) => each.id === id);
    const series = plan?.series;
    if (!plan || !series) return null;
    for (const each of this.plans)
      if (each.series?.id === series.id) {
        each.series = { ...each.series, rsvp: choice };
        if (Date.parse(each.startsAt) > Date.now())
          this.answer(each.id, choice);
      }
    return this.view(plan);
  }

  answer(id: string, choice: RsvpChoice) {
    const plan = this.plans.find((each) => each.id === id);
    if (!plan) return null;
    const list = this.listOf(id);
    const mine = list.find((each) => each.userId === this.who.id);
    const going = list.filter((each) => each.state === "going").length;
    const full = plan.capacity !== null && going >= plan.capacity;
    const state: RsvpState =
      choice === "going" && full && mine?.state !== "going"
        ? "waitlist"
        : choice;
    if (mine) mine.state = state;
    else list.push({ userId: this.who.id, state });
    return this.view(plan);
  }

  overview(): CommunityOverview {
    return {
      path: base,
      signedIn: true,
      readOnly: false,
      groups: [],
      spaces: [
        {
          ...general,
          description: "Say hello.",
          type: "discussion",
          groupId: null,
          open: true,
          lock: null,
          canPost: true,
          postNote: null,
          moderator: false,
          unread: 0,
          slowModeSeconds: 0,
          join: null,
        },
      ],
      freshCount: 0,
      queue: null,
      lastVisitAt: null,
      join: null,
    };
  }

  async route(route: Route) {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(
      /^\/api\/community/,
      "",
    );
    const method = request.method();
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, json: body });
    if (method === "GET" && path === "") return json(this.overview());
    if (method === "POST" && path === "/visit") return json({ ok: true });
    if (method === "GET" && path === "/notifications/count")
      return json({ unread: 0, active: true });
    if (method === "GET" && path === "/feed")
      return json({ posts: [], next: null });
    if (method === "GET" && path === "/events") {
      const now = Date.now();
      const views = this.plans.map((plan) => this.view(plan));
      return json({
        upcoming: views.filter((each) => Date.parse(each.endsAt) > now),
        past: views.filter((each) => Date.parse(each.endsAt) <= now),
        signedIn: true,
        readOnly: false,
      });
    }
    const one = /^\/events\/([^/]+)(\/rsvp)?$/.exec(path);
    if (one) {
      const id = one[1] ?? "";
      if (method === "PUT" && one[2]) {
        const { choice, forSeries } = request.postDataJSON() as {
          choice: RsvpChoice;
          forSeries: boolean;
        };
        this.rsvps.push({ id, choice, ...(forSeries && { forSeries }) });
        const view = forSeries
          ? this.answerSeries(id, choice)
          : this.answer(id, choice);
        return view
          ? json(view)
          : json({ error: { message: "Not here" } }, 404);
      }
      const plan = this.plans.find((each) => each.id === id);
      return plan
        ? json(this.view(plan))
        : json({ error: { message: "Not here" } }, 404);
    }
    if (method === "POST" && path === "/calendar") {
      const { reset } = request.postDataJSON() as { reset: boolean };
      this.feeds.push(reset);
      const made = this.feeds.filter(Boolean).length;
      return json({
        url: `https://example.test/api/community/calendar/feed${made}.mac.ics`,
      });
    }
    if (path === "/preferences") {
      if (method === "PUT") {
        const input = request.postDataJSON() as CommunityPreferencesInput;
        this.preferenceSaves.push(input);
        this.preferences = {
          ...this.preferences,
          email: { ...this.preferences.email, ...input.email },
        };
      }
      return json(this.preferences);
    }
    return json({ error: { message: "Not found" } }, 404);
  }
}

const session = (person: Person) => ({
  session: {
    id: `session_${person.id}`,
    userId: person.id,
    activeOrganizationId: null,
    expiresAt: "2027-01-01T00:00:00.000Z",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  user: {
    id: person.id,
    name: person.name,
    email: `${person.id}@example.com`,
    emailVerified: true,
    onboardedAt: "2026-01-01T00:00:00.000Z",
    role: person.role,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
});

function sitePage(path: string): SitePage {
  if (!communityPage || !headerPage) throw new Error("Template pages missing");
  const at = communityAddress(base, path) ?? { view: "home" as const };
  return {
    page: {
      slug: communityPage.slug,
      title: communityPage.title,
      description: communityPage.description,
      content: templateContent(communityPage),
      publishedAt: "2026-01-01T00:00:00.000Z",
    },
    header: {
      slug: headerPage.slug,
      title: headerPage.title,
      description: "",
      content: templateContent(headerPage),
      publishedAt: "2026-01-01T00:00:00.000Z",
    },
    footer: null,
    path,
    community: { path: base, at },
  };
}

async function stubbed(page: Page, who: Person = ana) {
  const fake = new FakeEvents();
  fake.who = who;
  await stubShell(page);
  await page
    .context()
    .route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: session(fake.who) }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) => {
      const path = new URL(route.request().url()).searchParams.get("path");
      return route.fulfill({ json: sitePage(path ?? base) });
    },
  );
  await page.route(
    (url) => url.pathname.startsWith("/api/community"),
    (route) => fake.route(route),
  );
  return fake;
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
async function shots(page: Page, name: string) {
  const dir = process.env.SHOTS_DIR;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  const was = page.viewportSize();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width < 992 ? 844 : 900 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(dir, `${name}-${width}.png`) });
  }
  if (was) await page.setViewportSize(was);
}

/** The month an ISO time falls in, in the browser's (and this run's) zone. */
const monthOf = (iso: string) => {
  const at = new Date(iso);
  return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}`;
};

test("a member finds an event, answers going, and gets the meeting's link when the doors open", async ({
  page,
  isMobile,
}) => {
  const fake = await stubbed(page);
  const call = fake.plans[0] as Plan;
  await page.goto(base);
  if (isMobile) {
    await page.getByRole("button", { name: "Spaces" }).click();
    await page
      .getByRole("dialog", { name: "Spaces" })
      .getByRole("link", { name: "Events" })
      .click();
  } else
    await page
      .getByRole("navigation", { name: "Spaces" })
      .getByRole("link", { name: "Events" })
      .click();
  await expect(page).toHaveURL(/\/community\/events$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Events" }),
  ).toBeVisible();

  if (isMobile) {
    // A phone gets the agenda, not the month.
    await expect(
      page.getByRole("heading", { name: "Coming up" }),
    ).toBeVisible();
    await expect(page.locator(".cm-month")).toBeHidden();
  } else {
    // The month the call is in, with the call on its day.
    await page.goto(
      `${communityHref.events(base)}?month=${monthOf(call.startsAt)}`,
    );
    await expect(page.locator(".cm-month-grid")).toBeVisible();
    await expect(page.locator(".cm-agenda")).toBeHidden();
    await expect(
      page.locator(".cm-day-event", { hasText: call.title }).first(),
    ).toBeVisible();
    // The month after is in the address.
    await page.getByRole("link", { name: "The month after" }).click();
    await expect(page).toHaveURL(/\?month=\d{4}-\d{2}$/);
    await page.goBack();
  }
  // The past event links its replay.
  await expect(
    page.getByRole("heading", { name: "Past events" }),
  ).toBeVisible();
  const past = page.locator(".cm-event-card", { hasText: "Launch week retro" });
  await expect(past.getByText("Replay", { exact: true })).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);

  await page.getByRole("link", { name: call.title }).first().click();
  await expect(page).toHaveURL(new RegExp(`/community/events/${call.id}$`));
  await expect(
    page.getByRole("heading", { level: 1, name: call.title }),
  ).toBeVisible();
  await expect(page.getByText("Hosted by Grace Hopper")).toBeVisible();
  await expect(page.locator(".cm-prose strong")).toHaveText("your questions");
  await expect(page.getByText("0 going")).toBeVisible();
  // Before answering, the link's promise is for who's going.
  await expect(
    page.getByText(
      "Answer Going and the meeting's link shows here 15 minutes before it starts.",
    ),
  ).toBeVisible();

  // Add to calendar: the file from the server, Google and Outlook with the
  // event's details and never a meeting link.
  await expect(
    page.getByRole("link", { name: "Calendar file (.ics)" }),
  ).toHaveAttribute("href", `/api/community/events/${call.id}/ics`);
  const google = await page
    .getByRole("link", { name: "Google" })
    .getAttribute("href");
  const googleUrl = new URL(google ?? "");
  expect(googleUrl.host).toBe("calendar.google.com");
  expect(googleUrl.searchParams.get("text")).toBe(call.title);
  expect(google).not.toContain("meet.example.test");

  const group = page.getByRole("group", { name: "Your answer" });
  await group.getByRole("button", { name: "Going" }).click();
  await expect(group.getByRole("button", { name: "Going" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByText("1 going")).toBeVisible();
  await expect(
    page.getByText(/The meeting's link shows here from .+, 15 minutes before/),
  ).toBeVisible();
  expect(fake.rsvps).toEqual([{ id: call.id, choice: "going" }]);

  // The doors open: the next read brings the link.
  fake.doorsOpen = true;
  await page.reload();
  await expect(
    page.getByRole("link", { name: "Join the meeting" }),
  ).toHaveAttribute("href", "https://meet.example.test/members-call");
  expect(await overflowsSideways(page)).toBe(false);

  // Changing their mind takes it away again.
  await group.getByRole("button", { name: "Maybe" }).click();
  await expect(page.getByText("0 going · 1 maybe")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Join the meeting" }),
  ).toHaveCount(0);
});

test("a full event puts going on the waitlist, with their place", async ({
  page,
}) => {
  const fake = await stubbed(page);
  const workshop = fake.plans[1] as Plan;
  await page.goto(communityHref.event(base, workshop.id));
  await expect(page.getByText("12 Harbour Street, Leith")).toBeVisible();
  await expect(page.getByText("1 going · full")).toBeVisible();
  const group = page.getByRole("group", { name: "Your answer" });
  await group.getByRole("button", { name: "Join the waitlist" }).click();
  await expect(
    group.getByRole("button", { name: "On the waitlist" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("status")).toContainText(
    "you're next on the waitlist",
  );
  await expect(page.getByText("1 going · 1 waiting · full")).toBeVisible();
  // In person: no meeting link to wait for.
  await expect(page.getByText(/meeting's link/)).toHaveCount(0);
  expect(await overflowsSideways(page)).toBe(false);
});

test("a member answers every date of a series, and reads a past event's notes", async ({
  page,
  isMobile,
}) => {
  const fake = await stubbed(page);
  const [first, second] = fake.plans.filter((plan) => plan.series);
  if (!first || !second) throw new Error("The series is missing");
  await page.goto(communityHref.events(base));
  // A phone's agenda names each date's series. A wide page's month grid has
  // no room for it (and the dates may fall next month), so there the event
  // page says it, below.
  if (isMobile)
    await expect(
      page
        .locator(".cm-agenda .cm-event-card", { hasText: "Office hours" })
        .first()
        .getByText(/Every week on Thursday/),
    ).toBeVisible();

  await page.goto(communityHref.event(base, first.id));
  await expect(page.getByText("Every week on Thursday")).toBeVisible();
  // No meeting link yet: the page says so, and makes nothing up.
  await expect(
    page.getByText("The host hasn't added the meeting's link yet."),
  ).toBeVisible();
  const answerFor = page.getByRole("group", { name: "Answer for" });
  await expect(answerFor.getByLabel("This date")).toBeChecked();
  await answerFor.getByLabel("Every date").check();
  await expect(page.getByRole("status")).toContainText(
    "Your answer goes on every date still to come",
  );
  const group = page.getByRole("group", { name: "Your answer" });
  await group.getByRole("button", { name: "Going" }).click();
  await expect(group.getByRole("button", { name: "Going" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByRole("status")).toContainText(
    "You answered Going for every date",
  );
  expect(fake.rsvps).toEqual([
    { id: first.id, choice: "going", forSeries: true },
  ]);
  // The next date has the answer too, and opens on "Every date".
  await page.goto(communityHref.event(base, second.id));
  await expect(
    page.getByRole("group", { name: "Answer for" }).getByLabel("Every date"),
  ).toBeChecked();
  await expect(page.getByText("1 going")).toBeVisible();
  // Answering one date leaves the series alone.
  await page
    .getByRole("group", { name: "Answer for" })
    .getByLabel("This date")
    .check();
  await page
    .getByRole("group", { name: "Your answer" })
    .getByRole("button", { name: "Can't go" })
    .click();
  await expect
    .poll(() => fake.rsvps.at(-1))
    .toEqual({
      id: second.id,
      choice: "not",
    });
  expect(await overflowsSideways(page)).toBe(false);

  // The past event: what was covered, then the chat's summary.
  await page.goto(communityHref.event(base, fake.plans[2]?.id ?? ""));
  await expect(
    page.getByRole("heading", { name: "What was covered" }),
  ).toBeVisible();
  await expect(
    page.getByText("We went through the launch week numbers."),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "From the chat" }),
  ).toBeVisible();
  await expect(page.locator(".cm-recap strong")).toHaveText("pricing");
  await expect(page.getByRole("group", { name: "Answer for" })).toHaveCount(0);
});

test("a member turns event emails off and gets their calendar address", async ({
  page,
}) => {
  const fake = await stubbed(page);
  await page.goto(communityHref.settings(base));
  const emails = page.getByRole("checkbox", { name: /^Events you answered/ });
  await expect(emails).toBeChecked();
  await emails.click();
  await expect
    .poll(() => fake.preferenceSaves)
    .toEqual([{ email: { eventEmails: false } }]);
  await expect(emails).not.toBeChecked();

  await page.getByRole("button", { name: "Show my calendar address" }).click();
  const address = page.getByLabel("Your calendar address");
  await expect(address).toHaveValue(
    "https://example.test/api/community/calendar/feed0.mac.ics",
  );
  // A new address stops the old one: it asks first.
  await page.getByRole("button", { name: "Make a new address" }).click();
  await page
    .getByRole("group", { name: /The old one stops working/ })
    .getByRole("button", { name: "Make a new address" })
    .click();
  await expect(address).toHaveValue(
    "https://example.test/api/community/calendar/feed1.mac.ics",
  );
  expect(fake.feeds).toEqual([false, true]);
  expect(await overflowsSideways(page)).toBe(false);
});

/* Admin → Community → Events -------------------------------------------------- */

const adminCommunity: AdminCommunity = {
  settings: {
    path: base,
    escalateHours: 24,
    holdFirstPosts: false,
    join: { on: false, questions: [] },
  },
  groups: [],
  spaces: [
    {
      ...general,
      description: "Say hello.",
      type: "discussion",
      access: { signedIn: true },
      accessSentence: "Every member",
      groupId: null,
      position: 0,
      posts: 0,
      slowModeSeconds: 0,
      join: { on: false, questions: [] },
    },
  ],
  moderators: [],
  courses: [{ id: "course_growth", title: "Growth" }],
  page: "published",
  bans: [],
  drafts: [],
  reports: { open: 0, escalated: 0, held: 0, joins: 0 },
};

test("an admin adds an event, sees who answered and makes its replay a lesson", async ({
  page,
}) => {
  const fake = new FakeEvents();
  const made: CommunityEventInput[] = [];
  const replays: unknown[] = [];
  const past = fake.view(fake.plans[2] as Plan);
  const ended: AdminCommunityEvent = {
    ...past,
    replay: null,
    going: 2,
    spaceId: general.id,
    hostId: admin.id,
    meetingUrl: "https://meet.example.test/retro",
    streamUrl: "",
    published: true,
    cancelledAt: null,
    notes: "We covered the launch.",
    chatSummary: "",
    recording: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    replayLessonId: null,
    designId: null,
    createdBy: admin.id,
    updatedAt: past.startsAt,
  };
  const events: AdminCommunityEvent[] = [ended];
  await stubShell(page);
  await page
    .context()
    .route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: session(admin) }),
  );
  await page.route("**/api/admin/community", (route) =>
    route.fulfill({ json: adminCommunity }),
  );
  await page.route("**/api/admin/community/events", async (route) => {
    if (route.request().method() === "POST") {
      const input = route.request().postDataJSON() as CommunityEventInput;
      made.push(input);
      const event: AdminCommunityEvent = {
        ...ended,
        id: "0b7c2f4e-1a2b-4c3d-8e9f-000000000004",
        title: input.title,
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        status: "upcoming",
        going: 0,
        meetingUrl: input.meetingUrl ?? "",
        recording: "",
        notes: "",
        href: communityHref.event(base, "0b7c2f4e-1a2b-4c3d-8e9f-000000000004"),
      };
      events.unshift(event);
      return route.fulfill({ status: 201, json: event });
    }
    return route.fulfill({
      json: {
        events,
        hosts: [{ id: admin.id, name: admin.name }],
        courses: [
          {
            id: "course_growth",
            title: "Growth",
            modules: [
              { id: "mod_start", title: "Getting started" },
              { id: "mod_calls", title: "Members' calls" },
            ],
          },
        ],
        timeZone: "Europe/London",
      },
    });
  });
  await page.route(
    `**/api/admin/community/events/${ended.id}/attendees`,
    (route) =>
      route.fulfill({
        json: {
          attendees: [
            {
              userId: "u_ana",
              registrationId: null,
              newsletter: false,
              name: "Ana Reyes",
              email: "ana@example.com",
              rsvp: "going",
              at: past.startsAt,
              came: past.startsAt,
            },
            {
              userId: "u_bo",
              registrationId: null,
              newsletter: false,
              name: "Bo Lind",
              email: "bo@example.com",
              rsvp: "maybe",
              at: past.startsAt,
              came: null,
            },
            // Came to the live room without answering (PRD 118, part C).
            {
              userId: "u_cy",
              registrationId: null,
              newsletter: false,
              name: "Cy Okafor",
              email: "cy@example.com",
              rsvp: null,
              at: past.startsAt,
              came: past.startsAt,
            },
          ],
        },
      }),
  );
  await page.route(
    `**/api/admin/community/events/${ended.id}/replay`,
    (route) => {
      replays.push(route.request().postDataJSON());
      const replayed: AdminCommunityEvent = {
        ...ended,
        replayLessonId: "lesson_1",
        replay: {
          title: ended.title,
          href: "/courses/growth/launch-week-retro",
        },
      };
      events.splice(events.indexOf(ended), 1, replayed);
      return route.fulfill({ json: replayed });
    },
  );

  // Admin → Events lists it under Past; its page has who answered.
  await page.goto("/admin/events?show=past");
  await page.getByRole("link", { name: ended.title }).first().click();
  await expect(page).toHaveURL(new RegExp(`/admin/events/${ended.id}`));
  await expect(page.getByRole("heading", { name: ended.title })).toBeVisible();

  // Who answered: names, emails and answers.
  await page.getByRole("radio", { name: /^People/ }).click();
  await expect(page).toHaveURL(/tab=people/);
  await expect(page.getByText("ana@example.com")).toBeVisible();
  await expect(page.getByText("Maybe", { exact: true })).toBeVisible();
  await expect(page.getByText(/2 came to the live room/)).toBeVisible();
  const cy = page.getByRole("listitem").filter({ hasText: "Cy Okafor" });
  await expect(cy.getByText("Came", { exact: true })).toBeVisible();
  await expect(cy.getByText("No answer", { exact: true })).toBeVisible();
  await page.getByRole("radio", { name: "Details" }).click();

  // Its notes open in the rich text editor as they were written (PRD 155,
  // part D).
  await expect(
    page.getByRole("textbox", { name: "Notes", exact: true }),
  ).toHaveText("We covered the launch.");

  // The replay goes to a chosen module.
  await page.getByRole("button", { name: "Make the replay a lesson" }).click();
  const replay = page.getByRole("dialog", { name: "Make the replay a lesson" });
  await replay.getByLabel("Module").selectOption("mod_calls");
  await replay.getByRole("button", { name: "Make the lesson" }).click();
  await expect
    .poll(() => replays)
    .toEqual([{ courseId: "course_growth", moduleId: "mod_calls" }]);
  await expect(
    page.getByRole("link", { name: ended.title, exact: true }),
  ).toHaveAttribute("href", "/courses/growth/launch-week-retro");
  await expect(
    page.getByRole("button", { name: "Make the replay a lesson" }),
  ).toHaveCount(0);

  // A new event for a space's members: tomorrow at six in the site's time
  // zone, online.
  await page.getByRole("link", { name: "All events" }).click();
  await page.getByRole("link", { name: "New event" }).first().click();
  await expect(page).toHaveURL(/\/admin\/events\/new/);
  await page.getByRole("radio", { name: /^Members of a space/ }).check();
  await page.getByLabel("Title", { exact: true }).fill("Office hours");
  // The description is written as it will look, and sent as Markdown.
  await page.getByRole("textbox", { name: "Description", exact: true }).click();
  await page.keyboard.type("Bring a ");
  await page.keyboard.press("ControlOrMeta+b");
  await page.keyboard.type("question");
  await page.keyboard.press("ControlOrMeta+b");
  await page.keyboard.type(".");
  await expect(page.getByLabel("Time zone")).toHaveValue("Europe/London");
  await page.getByLabel("Meeting link").fill("https://meet.example.test/oh");
  await page.getByRole("spinbutton", { name: /^Places/ }).fill("20");
  await page.getByRole("button", { name: "Publish" }).click();
  await expect.poll(() => made.length).toBe(1);
  const input = made[0] as CommunityEventInput;
  expect(input).toMatchObject({
    audience: "space",
    spaceId: general.id,
    title: "Office hours",
    description: "Bring a **question**.",
    timeZone: "Europe/London",
    place: "online",
    meetingUrl: "https://meet.example.test/oh",
    capacity: 20,
    published: true,
  });
  expect(Date.parse(input.endsAt) - Date.parse(input.startsAt)).toBe(hour);
  await expect(page).toHaveURL(/\/admin\/events\/0b7c2f4e-[\w-]+0004/);
  await expect(
    page.getByRole("heading", { name: "Office hours" }),
  ).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);
});

test("an admin adds a weekly series, changes a date and the ones after it, and cancels the rest", async ({
  page,
}) => {
  const fake = new FakeEvents();
  const plan = fake.plans.find((each) => each.series);
  if (!plan) throw new Error("The series is missing");
  const date: AdminCommunityEvent = {
    ...fake.view(plan),
    spaceId: general.id,
    hostId: admin.id,
    meetingUrl: "",
    streamUrl: "",
    published: true,
    cancelledAt: null,
    notes: "",
    chatSummary: "",
    recording: "",
    replayLessonId: null,
    designId: null,
    createdBy: admin.id,
    updatedAt: plan.startsAt,
  };
  const events: AdminCommunityEvent[] = [date];
  const made: CommunityEventInput[] = [];
  const edits: unknown[] = [];
  const cancels: string[] = [];
  const dateApi = `/api/admin/community/events/${date.id}`;
  await stubShell(page);
  await page
    .context()
    .route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: session(admin) }),
  );
  await page.route("**/api/admin/community", (route) =>
    route.fulfill({ json: adminCommunity }),
  );
  await page.route("**/api/admin/community/events", async (route) => {
    if (route.request().method() === "POST") {
      const input = route.request().postDataJSON() as CommunityEventInput;
      made.push(input);
      const event: AdminCommunityEvent = {
        ...date,
        id: "0b7c2f4e-1a2b-4c3d-8e9f-000000000020",
        title: input.title,
        startsAt: input.startsAt,
        endsAt: input.endsAt,
      };
      events.push(event);
      return route.fulfill({ status: 201, json: event });
    }
    return route.fulfill({
      json: {
        events,
        hosts: [{ id: admin.id, name: admin.name }],
        courses: [],
        timeZone: "Europe/London",
      },
    });
  });
  await page.route(
    (url) => url.pathname === dateApi,
    (route) => {
      edits.push(route.request().postDataJSON());
      return route.fulfill({ json: date });
    },
  );
  await page.route(
    (url) => url.pathname === `${dateApi}/cancel`,
    (route) => {
      cancels.push(new URL(route.request().url()).search);
      return route.fulfill({
        json: { ...date, status: "cancelled", cancelledAt: date.startsAt },
      });
    },
  );

  // A date of a series says which series it's in.
  await page.goto(`/admin/events/${date.id}`);
  await expect(
    page.getByText(
      "Every week on Thursday. Each date keeps its own registrations and reminders.",
    ),
  ).toBeVisible();

  // A new series: every week from tomorrow, until a last date.
  const until = new Date(Date.now() + 90 * day).toISOString().slice(0, 10);
  await page.getByRole("link", { name: "All events" }).click();
  await page.getByRole("link", { name: "New event" }).first().click();
  await page.getByLabel("Title", { exact: true }).fill("Weekly office hours");
  await expect(page.getByLabel("Last date")).toHaveCount(0);
  await page.getByLabel("Repeats").selectOption("weekly");
  await expect(
    page.getByText(/^Every week on \w+day\. Dates are added 8 ahead/),
  ).toBeVisible();
  await page.getByLabel("Last date").fill(until);
  await page.getByRole("button", { name: "Publish" }).click();
  await expect.poll(() => made.length).toBe(1);
  expect(made[0]?.repeat).toEqual({ every: "weekly", until });
  await expect(page.getByText("Published the event")).toBeVisible();

  // A meeting link for this date and the ones after it: only that is sent.
  await page.goto(`/admin/events/${date.id}`);
  await page.getByLabel("Meeting link").fill("https://meet.example.test/oh");
  const change = page.getByRole("group", { name: "Change" });
  await expect(change.getByLabel("This date", { exact: true })).toBeChecked();
  await change.getByLabel("This date and the ones after it").check();
  await expect(page.getByLabel("Last date")).toHaveValue("");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(() => edits)
    .toEqual([
      { meetingUrl: "https://meet.example.test/oh", applyTo: "following" },
    ]);
  await expect(
    page.getByText("Saved this date and the ones after it"),
  ).toBeVisible();

  // Cancelling the rest of the series asks which dates.
  await page.getByRole("button", { name: "Cancel event" }).click();
  const confirm = page.getByRole("alertdialog");
  await confirm
    .getByRole("group", { name: "Cancel" })
    .getByLabel("This date and the ones after it")
    .check();
  await expect(confirm).toContainText("the series makes no more dates");
  await confirm.getByRole("button", { name: "Cancel the event" }).click();
  await expect.poll(() => cancels).toEqual(["?applyTo=following"]);
  expect(await overflowsSideways(page)).toBe(false);
});

test("an admin sets the tickets an event for anyone sells, and sees each on People", async ({
  page,
}) => {
  const fake = new FakeEvents();
  const plan = fake.plans[0] as Plan;
  const event: AdminCommunityEvent = {
    ...fake.view(plan),
    audience: "anyone",
    space: null,
    slug: "founders-supper",
    spaceId: null,
    hostId: admin.id,
    meetingUrl: "",
    streamUrl: "",
    published: true,
    cancelledAt: null,
    notes: "",
    chatSummary: "",
    recording: "",
    replayLessonId: null,
    designId: null,
    createdBy: admin.id,
    updatedAt: plan.startsAt,
  };
  const empty: AdminEventTickets = {
    eventId: event.id,
    currency: "gbp",
    capacity: 40,
    registered: 0,
    sold: 0,
    held: 0,
    waiting: 0,
    offered: 0,
    tiers: [],
    checkout: "on",
    productId: null,
    settings: defaultTicketSettings,
    codes: [],
    memberChoices: { spaces: [], courses: [] },
    requests: [],
    waitlist: [],
    refundable: 0,
    updatedAt: null,
  };
  const saves: unknown[] = [];
  await stubShell(page);
  await page
    .context()
    .route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: session(admin) }),
  );
  await page.route("**/api/admin/community", (route) =>
    route.fulfill({ json: adminCommunity }),
  );
  await page.route("**/api/admin/community/events", (route) =>
    route.fulfill({
      json: {
        events: [event],
        hosts: [{ id: admin.id, name: admin.name }],
        courses: [],
        timeZone: "Europe/London",
      },
    }),
  );
  await page.route(`**/api/admin/events/${event.id}/tickets`, async (route) => {
    if (route.request().method() !== "PUT")
      return route.fulfill({ json: empty });
    const input = route.request().postDataJSON() as {
      tiers: { name: string; price: number }[];
    };
    saves.push(input);
    return route.fulfill({
      json: {
        ...empty,
        productId: "prod_tickets",
        updatedAt: "2026-12-09T12:00:00.000Z",
        tiers: input.tiers.map((each, index) => ({
          id: `tier_${index}`,
          description: "",
          capacity: null,
          salesStart: null,
          salesEnd: null,
          minPerOrder: 1,
          maxPerOrder: 10,
          accessCode: null,
          payWhatYouWant: false,
          members: null,
          approval: false,
          sold: 0,
          held: 0,
          waiting: 0,
          offered: 0,
          state: "on_sale",
          ...each,
        })),
      } satisfies AdminEventTickets,
    });
  });
  await page.route(
    `**/api/admin/community/events/${event.id}/attendees`,
    (route) =>
      route.fulfill({
        json: {
          attendees: [
            {
              userId: null,
              registrationId: null,
              ticket: { id: "t1", tier: "Early bird", code: "K7QX-29PD" },
              newsletter: false,
              name: "Ana Reyes",
              email: "ana@example.com",
              rsvp: "going",
              at: plan.startsAt,
              came: null,
            },
            {
              userId: null,
              registrationId: null,
              ticket: {
                id: "t2",
                tier: "Standard",
                code: "M3RT-88KD",
                answers: [{ label: "Dietary needs", value: "Vegan" }],
                checkedInAt: plan.startsAt,
                checkedInBy: "Sam",
                door: "cash",
              },
              newsletter: false,
              name: "Bo Baker",
              email: "bo@example.com",
              rsvp: "going",
              at: plan.startsAt,
              came: plan.startsAt,
            },
          ],
        },
      }),
  );
  // The door staff link (part C1): none yet, then made.
  const doorLinks: string[] = [];
  await page.route(`**/api/admin/events/${event.id}/door-link`, (route) => {
    const method = route.request().method();
    doorLinks.push(method);
    return route.fulfill({
      json: {
        href: method === "POST" ? `/door/${event.id}.1.signature` : null,
        adminHref: `/door/${event.id}`,
      },
    });
  });

  await page.goto(`/admin/events/${event.id}`);
  await page.getByRole("radio", { name: "Tickets" }).click();
  await expect(page).toHaveURL(/tab=tickets/);
  await expect(
    page.getByText(/No tickets: the event takes free/),
  ).toBeVisible();

  // Two tickets; the second needs a name before anything is sent.
  await page.getByRole("button", { name: "Add a ticket" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Early bird");
  await page.getByRole("button", { name: "Add a ticket" }).click();
  await page.getByRole("button", { name: "Save tickets" }).click();
  await expect(page.getByText("Name ticket 2")).toBeVisible();
  expect(saves).toEqual([]);
  await page.getByLabel("Name", { exact: true }).nth(1).fill("Standard");
  await page.getByLabel("Price", { exact: true }).nth(1).fill("25");

  // The options (part B2a): a group discount, a booking fee shown on the
  // first paid ticket, and a question for each ticket.
  await page.getByRole("switch", { name: /^Group discount/ }).click();
  await page.getByLabel("From this many tickets").fill("4");
  await page.getByRole("switch", { name: /^Booking fee/ }).click();
  await page.getByLabel(/^Amount/).fill("1.50");
  await expect(page.getByTestId("fee-example")).toHaveText(
    "A £25.00 ticket costs £26.50 (£1.50 booking fee).",
  );
  await page.getByRole("button", { name: "Add a question" }).click();
  await page.getByLabel("Question 1", { exact: true }).fill("Dietary needs");
  // Two tickets' fields fit a phone (before the toast, which slides in).
  expect(await overflowsSideways(page)).toBe(false);
  await shots(page, "admin-ticket-options");
  await page.getByRole("button", { name: "Save tickets" }).click();
  await expect.poll(() => saves.length).toBe(1);
  expect(saves[0]).toEqual({
    baseUpdatedAt: null,
    tiers: [
      expect.objectContaining({ name: "Early bird", price: 0 }),
      expect.objectContaining({ name: "Standard", price: 2500 }),
    ],
    settings: {
      groupDiscount: { minTickets: 4, percentOff: 10 },
      bookingFee: { fixed: 150, percent: 0 },
      questions: [
        expect.objectContaining({
          label: "Dietary needs",
          kind: "text",
          per: "ticket",
          required: false,
        }),
      ],
      transfers: true,
      cancellation: null,
    },
  });
  await expect(page.getByText("Tickets saved")).toBeVisible();
  await expect(page.getByText("0 sold").first()).toBeVisible();
  await shots(page, "admin-tickets");

  // People lists each ticket with its kind.
  await page.getByRole("radio", { name: /^People/ }).click();
  const ana = page.getByRole("listitem").filter({ hasText: "Ana Reyes" });
  await expect(ana.getByText("Early bird", { exact: true })).toBeVisible();
  await expect(ana.getByText("Going", { exact: true })).toBeVisible();

  // Part C1: who came in at the door, by whom, and what they answered.
  const bo = page.getByRole("listitem").filter({ hasText: "Bo Baker" });
  await expect(bo.getByTestId("came")).toHaveText(/^In .+, let in by Sam$/);
  await expect(bo.getByTestId("answers")).toHaveText("Dietary needs: Vegan");
  await expect(bo.getByText("Door sale · Cash")).toBeVisible();
  await expect(bo.getByText("In", { exact: true })).toBeVisible();

  // The door: its page, and a staff link made for whoever's on it.
  await expect(
    page.getByRole("link", { name: /Open the door page/ }),
  ).toHaveAttribute("href", `/door/${event.id}`);
  await page.getByRole("button", { name: "Make a door staff link" }).click();
  await expect(page.getByLabel("Door staff link")).toHaveValue(
    new RegExp(`/door/${event.id}\\.1\\.signature$`),
  );
  expect(doorLinks[0]).toBe("GET");
  expect(doorLinks.filter((method) => method === "POST")).toHaveLength(1);
  await shots(page, "admin-people");

  // Filtered in the address, and the CSV takes the same filters.
  await page.getByLabel("Came", { exact: true }).click();
  await page.getByRole("option", { name: "Not in yet" }).click();
  await expect(page).toHaveURL(/in=no/);
  await expect(page.getByTestId("attendees-shown")).toHaveText("1 shown");
  await expect(bo).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Export CSV/ })).toHaveAttribute(
    "href",
    `/api/admin/community/events/${event.id}/attendees.csv?in=no`,
  );
  await page.getByLabel("Find", { exact: true }).fill("zed");
  await expect(page.getByText("Nobody matches these filters.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Find", { exact: true })).toHaveValue("zed");
  await expect(page.getByText("Nobody matches these filters.")).toBeVisible();
});

test("part B2b: an admin makes a members' tier that needs their yes, answers a request, sees the waitlist and refunds everyone", async ({
  page,
}) => {
  const fake = new FakeEvents();
  const plan = fake.plans[0] as Plan;
  const event: AdminCommunityEvent = {
    ...fake.view(plan),
    audience: "anyone",
    space: null,
    slug: "founders-supper",
    spaceId: null,
    hostId: admin.id,
    meetingUrl: "",
    streamUrl: "",
    published: true,
    cancelledAt: null,
    notes: "",
    chatSummary: "",
    recording: "",
    replayLessonId: null,
    designId: null,
    createdBy: admin.id,
    updatedAt: plan.startsAt,
  };
  const guestList: AdminEventTickets["tiers"][number] = {
    id: "tier_guests",
    name: "Guest list",
    description: "",
    price: 2500,
    capacity: null,
    salesStart: null,
    salesEnd: null,
    minPerOrder: 1,
    maxPerOrder: 4,
    accessCode: null,
    payWhatYouWant: false,
    members: { course: "course_founders" },
    approval: true,
    sold: 3,
    held: 1,
    waiting: 1,
    offered: 0,
    state: "on_sale",
  };
  let data: AdminEventTickets = {
    eventId: event.id,
    currency: "gbp",
    capacity: 40,
    registered: 0,
    sold: 3,
    held: 1,
    waiting: 1,
    offered: 0,
    tiers: [guestList],
    checkout: "on",
    productId: "prod_tickets",
    settings: defaultTicketSettings,
    codes: [],
    memberChoices: {
      spaces: [],
      courses: [{ id: "course_founders", name: "Founders course" }],
    },
    requests: [
      {
        id: "req_1",
        name: "Ana Reyes",
        email: "ana@example.com",
        tickets: [{ name: "Ana Reyes", tier: "Guest list" }],
        total: 2500,
        until: "2026-12-16T18:00:00.000Z",
        at: "2026-12-09T18:00:00.000Z",
        charging: null,
      },
    ],
    waitlist: [
      {
        id: "w1",
        name: "Bo Lind",
        email: "bo@example.com",
        status: "offered",
        offerUntil: "2026-12-10T18:00:00.000Z",
        at: "2026-12-08T10:00:00.000Z",
      },
      {
        id: "w2",
        name: "Cy Park",
        email: "cy@example.com",
        status: "waiting",
        offerUntil: null,
        at: "2026-12-08T11:00:00.000Z",
      },
    ],
    refundable: 0,
    updatedAt: "2026-12-09T12:00:00.000Z",
  };
  const answered: string[] = [];
  const refunds: string[] = [];
  await stubShell(page);
  await page
    .context()
    .route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: session(admin) }),
  );
  await page.route("**/api/admin/community", (route) =>
    route.fulfill({ json: adminCommunity }),
  );
  await page.route("**/api/admin/community/events", (route) =>
    route.fulfill({
      json: {
        events: [event],
        hosts: [{ id: admin.id, name: admin.name }],
        courses: [],
        timeZone: "Europe/London",
      },
    }),
  );
  await page.route(`**/api/admin/events/${event.id}/tickets`, (route) =>
    route.fulfill({ json: data }),
  );
  await page.route(
    `**/api/admin/events/${event.id}/tickets/requests/*/*`,
    (route) => {
      answered.push(new URL(route.request().url()).pathname);
      // Paid: being charged until Stripe's webhook pays the order.
      data = {
        ...data,
        requests: data.requests.map((request) => ({
          ...request,
          charging: { since: "2026-12-10T09:00:00.000Z", late: false },
        })),
      };
      return route.fulfill({ json: { result: "approved", capturing: true } });
    },
  );
  await page.route(
    `**/api/admin/events/${event.id}/tickets/refund`,
    (route) => {
      refunds.push(route.request().method());
      data = { ...data, refundable: 0 };
      return route.fulfill({
        json: { refunded: 2, failed: 0, currency: "gbp", amount: 5000 },
      });
    },
  );
  await page.route(
    `**/api/admin/community/events/${event.id}/attendees`,
    (route) => route.fulfill({ json: { attendees: [] } }),
  );

  await page.goto(`/admin/events/${event.id}?tab=tickets`);
  // The tier: for people on a course, and needing a yes.
  await expect(page.getByLabel("Who can buy it")).toContainText(
    "People on a course",
  );
  await expect(page.getByLabel("Course", { exact: true })).toContainText(
    "Founders course",
  );
  await expect(
    page.getByRole("switch", { name: /^Needs your yes/ }),
  ).toBeChecked();
  // A request waiting for a yes is counted as that, not as in checkout.
  await expect(
    page.getByText("3 sold, 1 in checkout, 1 waiting for your yes.", {
      exact: false,
    }),
  ).toBeVisible();
  await expect(
    page.getByText("3 sold · 1 in checkout · 1 waiting for your yes", {
      exact: true,
    }),
  ).toBeVisible();

  // A request, answered.
  const requests = page.getByRole("listitem").filter({ hasText: "Ana Reyes" });
  await expect(
    requests.getByText("Guest list · £25.00 authorised", { exact: false }),
  ).toBeVisible();
  // The line, first first.
  await expect(page.getByText(/Offered a place until/)).toBeVisible();
  await expect(page.getByText("Waiting", { exact: true })).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);
  await shots(page, "admin-ticket-requests");
  await requests.getByRole("button", { name: "Approve" }).click();
  await expect(
    page.getByText(
      "Approved: Stripe is taking the payment, then their tickets are emailed",
    ),
  ).toBeVisible();
  expect(answered).toEqual([
    `/api/admin/events/${event.id}/tickets/requests/req_1/approve`,
  ]);
  // Being charged: no answers left to give, until Stripe confirms it.
  await expect(
    requests.getByText(/Charging: waiting for Stripe since/),
  ).toBeVisible();
  await expect(requests.getByRole("button", { name: "Approve" })).toHaveCount(
    0,
  );
  // Half an hour on, said plainly, with the webhook's two events.
  data = {
    ...data,
    requests: data.requests.map((request) => ({
      ...request,
      charging: { since: "2026-12-10T09:00:00.000Z", late: true },
    })),
  };
  await page.reload();
  await expect(
    requests.getByText(/Stripe hasn't confirmed this payment after 30 minutes/),
  ).toContainText("payment_intent.succeeded and payment_intent.canceled");
  expect(await overflowsSideways(page)).toBe(false);

  // Cancelled with paid orders left: Refund everyone, asked twice.
  data = { ...data, refundable: 2, waitlist: [], requests: [] };
  await page.reload();
  await page.getByRole("button", { name: "Refund everyone" }).click();
  expect(refunds).toEqual([]);
  await page.getByRole("button", { name: "Refund 2 orders" }).click();
  await expect(
    page.getByText(/Stripe is refunding 2 orders, £50\.00 in all/),
  ).toBeVisible();
  expect(refunds).toEqual(["POST"]);
});
