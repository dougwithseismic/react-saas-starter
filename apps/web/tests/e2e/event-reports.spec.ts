import { expect, type Page, test } from "@playwright/test";
import type {
  AdminCommunityEvent,
  EventReport,
  EventsReport,
} from "@repo/contracts";
import { signedIn } from "./email-editor-stubs";

// Event reports (PRD 147, part C3), against a stubbed API. An admin opens
// an event's Report tab: tickets by tier and day, revenue less refunds,
// where buyers came from, campaigns, discounts and the check-in with its
// no-shows, and a CSV of it. Admin → Analytics → Events shows the same
// across events in the window, each row opening its event's report. The
// demo viewer reads both whole: they hold no buyer. The numbers, who may
// read them and the CSV are tested against a database in apps/server
// (event-reports.test.ts).
const now = "2026-12-10T10:00:00.000Z";

const event: AdminCommunityEvent = {
  id: "ev_supper",
  space: null,
  spaceId: null,
  audience: "anyone",
  slug: "founders-supper",
  summary: "",
  doorsOpenAt: null,
  venue: null,
  hosts: [],
  agenda: [],
  faqs: [],
  refundPolicy: "",
  category: "",
  tags: [],
  title: "Founders' supper",
  description: "",
  cover: null,
  startsAt: "2026-12-05T18:00:00.000Z",
  endsAt: "2026-12-05T21:00:00.000Z",
  timeZone: "Europe/London",
  status: "ended",
  place: "in_person",
  address: "1 High Street, London",
  online: null,
  host: { id: "user_e2e", name: "Grace", image: null },
  capacity: 40,
  going: 8,
  maybe: 0,
  waitlist: 0,
  rsvp: null,
  position: null,
  canRsvp: false,
  replay: null,
  recap: null,
  series: null,
  href: "/events/founders-supper",
  hostId: "user_e2e",
  meetingUrl: "",
  streamUrl: "",
  published: true,
  cancelledAt: null,
  notes: "",
  chatSummary: "",
  recording: "",
  replayLessonId: null,
  designId: null,
  createdBy: "user_e2e",
  updatedAt: now,
};

const sections = {
  currency: "GBP",
  totals: {
    tickets: 8,
    orders: 4,
    revenue: 21400,
    free: 1,
    refunded: 3500,
    door: { tickets: 1, orders: 1, revenue: 3000 },
  },
  days: [
    { day: "2026-11-27", tickets: 2, revenue: 4000 },
    { day: "2026-11-28", tickets: 0, revenue: 0 },
    { day: "2026-11-29", tickets: 2, revenue: 5500 },
    { day: "2026-11-30", tickets: 3, revenue: 8900 },
    { day: "2026-12-05", tickets: 1, revenue: 3000 },
  ],
  discounts: [
    { code: "Group discount", group: true, tickets: 3, orders: 1, off: 1500 },
    { code: "EARLY", group: false, tickets: 2, orders: 1, off: 1000 },
  ],
  sources: [
    {
      source: "newsletter",
      via: "utm" as const,
      tickets: 2,
      orders: 1,
      revenue: 4000,
    },
    {
      source: "news.ycombinator.com",
      via: "first_visit" as const,
      tickets: 3,
      orders: 1,
      revenue: 8900,
    },
    {
      source: "google.com",
      via: "referrer" as const,
      tickets: 1,
      orders: 1,
      revenue: 5500,
    },
    {
      source: "At the door",
      via: "door" as const,
      tickets: 1,
      orders: 1,
      revenue: 3000,
    },
    {
      source: "Direct",
      via: "direct" as const,
      tickets: 1,
      orders: 0,
      revenue: 0,
    },
  ],
  campaigns: [{ campaign: "launch", tickets: 2, orders: 1, revenue: 4000 }],
  checkIn: { valid: 8, checkedIn: 3, rate: 3 / 8, noShows: 5 },
};

const report: EventReport = {
  event: {
    id: event.id,
    title: event.title,
    startsAt: event.startsAt,
    endsAt: event.endsAt,
    timeZone: event.timeZone,
    ended: true,
  },
  ...sections,
  tiers: [
    {
      id: "tier_general",
      name: "General",
      tickets: 6,
      orders: 3,
      revenue: 12400,
      checkedIn: 2,
    },
    {
      id: "tier_vip",
      name: "VIP",
      tickets: 2,
      orders: 1,
      revenue: 9000,
      checkedIn: 1,
    },
  ],
};

const across: EventsReport = {
  window: 30,
  ...sections,
  events: [
    {
      id: event.id,
      title: event.title,
      startsAt: event.startsAt,
      ended: true,
      tickets: 8,
      orders: 4,
      revenue: 21400,
      checkIn: sections.checkIn,
    },
    {
      id: "ev_social",
      title: "Winter social",
      startsAt: "2026-12-18T19:00:00.000Z",
      ended: false,
      tickets: 0,
      orders: 0,
      revenue: 0,
      checkIn: { valid: 0, checkedIn: 0, rate: null, noShows: null },
    },
  ],
};

/** The event and its report, and Analytics → Events, as the server answers them. */
async function stubReports(page: Page) {
  const asked: string[] = [];
  await page.route("**/api/admin/community/events", (route) =>
    route.fulfill({
      json: {
        events: [event],
        hosts: [{ id: "user_e2e", name: "Grace" }],
        courses: [],
        timeZone: "Europe/London",
      },
    }),
  );
  await page.route(
    `**/api/admin/community/events/${event.id}/report`,
    (route) => route.fulfill({ json: report }),
  );
  await page.route("**/api/admin/analytics/events*", (route) => {
    const days = Number(
      new URL(route.request().url()).searchParams.get("days"),
    );
    asked.push(`days=${days}`);
    return route.fulfill({ json: { ...across, window: days } });
  });
  return asked;
}

/** The four tiles above a report. */
async function expectTotals(page: Page) {
  const scope = page.getByTestId(/^events?-report$/);
  await expect(scope.getByText("Tickets sold", { exact: true })).toBeVisible();
  await expect(scope.getByText("1 free · 1 at the door")).toBeVisible();
  await expect(
    scope.getByText("£214.00", { exact: true }).first(),
  ).toBeVisible();
  await expect(scope.getByText("Less £35.00 refunded")).toBeVisible();
  await expect(scope.getByText("£53.50 on average")).toBeVisible();
  await expect(scope.getByText("38%", { exact: true }).first()).toBeVisible();
  await expect(scope.getByText("3 of 8 · 5 no-shows")).toBeVisible();
}

test("an event's Report tab: sales by tier, sources, campaigns, discounts and check-in, with its CSV", async ({
  page,
  isMobile,
}) => {
  await signedIn(page, "admin");
  await stubReports(page);
  await page.goto(`/admin/events/${event.id}`);
  await page.getByRole("radio", { name: "Report" }).click();
  await expect(page).toHaveURL(/tab=report/);
  const tab = page.getByTestId("event-report");
  await expect(
    tab.getByText(/Days are in the event's time zone \(Europe\/London\)/),
  ).toBeVisible();
  await expectTotals(page);

  const tiers = tab.getByRole("region", { name: "Tiers" });
  await expect(
    tiers.getByRole("row", { name: /General 6 £124\.00/ }),
  ).toBeVisible();
  await expect(tiers.getByRole("row", { name: /VIP 2 £90\.00/ })).toBeVisible();
  if (!isMobile)
    await expect(tiers.getByRole("cell", { name: "2 (33%)" })).toBeVisible();

  const sources = tab.getByRole("region", { name: "Where buyers came from" });
  await expect(
    sources.getByRole("row", { name: /newsletter UTM source/ }),
  ).toBeVisible();
  await expect(
    sources.getByRole("row", { name: /news\.ycombinator\.com First visit/ }),
  ).toBeVisible();
  await expect(
    sources.getByRole("row", { name: /google\.com Referring site/ }),
  ).toBeVisible();
  await expect(sources.getByRole("row", { name: /At the door/ })).toBeVisible();

  const campaigns = tab.getByRole("region", { name: "Campaigns" });
  await expect(campaigns.getByRole("cell", { name: "launch" })).toBeVisible();

  const discounts = tab.getByRole("region", { name: "Discounts" });
  await expect(
    discounts.getByRole("row", { name: /Group discount 3/ }),
  ).toBeVisible();
  await expect(discounts.getByRole("row", { name: /EARLY 2/ })).toBeVisible();
  await expect(discounts.getByText("£15.00")).toBeVisible();

  await expect(tab.getByRole("link", { name: "Export CSV" })).toHaveAttribute(
    "href",
    `/api/admin/community/events/${event.id}/report.csv`,
  );
});

test("the demo viewer reads an event's report whole, CSV and all", async ({
  page,
}) => {
  await signedIn(page, "viewer");
  await stubReports(page);
  await page.goto(`/admin/events/${event.id}?tab=report`);
  await expectTotals(page);
  // Counts and money only: nothing in it is masked or refused.
  await expect(
    page.getByTestId("event-report").getByRole("link", { name: "Export CSV" }),
  ).toBeVisible();
});

test("Admin → Analytics → Events: sales across events, each row opening its report", async ({
  page,
  isMobile,
}) => {
  await signedIn(page, "admin");
  const asked = await stubReports(page);
  await page.goto("/admin/analytics?view=events");
  await expect(page.getByRole("radio", { name: "Events" })).toBeChecked();
  await expectTotals(page);
  const view = page.getByTestId("events-report");
  const events = view.getByRole("region", { name: "Events" });
  if (!isMobile)
    await expect(
      events.getByRole("row", { name: /Founders' supper .* 8 £214\.00 38%/ }),
    ).toBeVisible();
  // One still to come, with nobody to let in yet.
  if (!isMobile)
    await expect(
      events.getByRole("row", { name: /Winter social/ }),
    ).toContainText("—");
  await expect(
    view
      .getByRole("region", { name: "Where buyers came from" })
      .getByText("newsletter"),
  ).toBeVisible();
  await page.getByRole("radio", { name: "7 days" }).click();
  await expect(page).toHaveURL(/days=7/);
  await expect.poll(() => asked.at(-1)).toBe("days=7");
  await events.getByText("Founders' supper").click();
  await expect(page).toHaveURL(
    new RegExp(`/admin/events/${event.id}\\?tab=report`),
  );
  await expect(page.getByTestId("event-report")).toBeVisible();
});
