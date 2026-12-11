import { expect, type Page, test } from "@playwright/test";
import {
  type EventPreview,
  type EventRegistration,
  eventPageSlugs,
  eventStartingDesigns,
  type PageContent,
  type PublicEvent,
  registrationHref,
  type SitePage,
  siteTemplate,
  templateContent,
} from "@repo/contracts";
import { cancelledApiFetch } from "./page-errors";
import { stubShell } from "./shell";

// The event blocks (PRD 155, part B), against a stubbed API. The
// template's Event page is built from them and shows each one the event
// has, hiding the rest: no hosts, no Hosts. The two starting designs (a
// workshop with a big date, a conference with its speakers first) draw
// the same event their way. An event block on any other page shows the
// event picked in its panel, its words filled in from that event, or
// nothing when that event's gone; registering there stays there. In the
// editor it shows a sample until one's picked, and a block the picked
// event hides shows faded with the reason.
const day = 86_400_000;
const hour = 3_600_000;
const now = Date.now();
const at = (offset: number) => new Date(now + offset).toISOString();

function publicEvent(
  slug: string,
  title: string,
  more: Partial<PublicEvent> = {},
): PublicEvent {
  return {
    id: `event_${slug}`,
    slug,
    title,
    summary: "Three short talks, then drinks.",
    cover: null,
    startsAt: at(9 * day),
    endsAt: at(9 * day + 3 * hour),
    timeZone: "Europe/London",
    status: "upcoming",
    place: "in_person",
    where: "The Old Library",
    category: "Meetup",
    tags: [],
    full: false,
    href: `/events/${slug}`,
    audience: "anyone",
    description: "Three founders talk about **one thing they'd change**.",
    doorsOpenAt: null,
    venue: {
      name: "The Old Library",
      address: "12 High Street, London",
      mapUrl: "",
      directions: "Ring the bell at the side door.",
      accessibility: "",
    },
    online: null,
    hosts: [
      { name: "Alex Chen", line: "Founder, Northwind", photo: null },
      { name: "Sam Rivera", line: "Host", photo: null },
    ],
    agenda: [{ time: "18:30", title: "Three talks", details: "" }],
    faqs: [{ question: "Is it free?", answer: "Yes, just register." }],
    refundPolicy: "Cancel from your email if you can't come.",
    capacity: 60,
    going: 24,
    placesLeft: 36,
    registration: { open: true, reason: null },
    tickets: null,
    replay: null,
    repeats: null,
    calendar: { ics: "#ics", google: "#google", outlook: "#outlook" },
    updatedAt: at(0),
    ...more,
  };
}

const meetup = publicEvent("founders-meetup", "Founders' meetup");
// Online, and nothing more than its time and a way to register.
const bare = publicEvent("quick-call", "Quick call", {
  place: "online",
  where: "",
  venue: null,
  description: "",
  hosts: [],
  agenda: [],
  faqs: [],
  refundPolicy: "",
});
const cancelled = publicEvent("called-off", "Called-off evening", {
  status: "cancelled",
  registration: { open: false, reason: "cancelled" },
});
const events = [meetup, bare, cancelled];

const eventPage = (() => {
  const page = siteTemplate.find((each) => each.slug === eventPageSlugs.event);
  if (!page) throw new Error("No Event page in the template");
  return page;
})();

const node = (
  type: string,
  props: Record<string, unknown>,
  parent: string | null,
  nodes: string[] = [],
) => ({
  type: { resolvedName: type },
  isCanvas: nodes.length > 0,
  props,
  displayName: type,
  custom: {},
  parent,
  hidden: false,
  nodes,
  linkedNodes: {},
});

// Another page, with event blocks that each name their event.
const launchNight = {
  ROOT: node("Page", {}, null, ["hosts", "countdown", "gone", "register"]),
  hosts: node(
    "EventHosts",
    { event: meetup.slug, heading: "Who's speaking", look: "cards" },
    "ROOT",
  ),
  countdown: node(
    "EventCountdown",
    { event: meetup.slug, label: "Doors in", look: "tiles", align: "left" },
    "ROOT",
  ),
  gone: node(
    "EventAgenda",
    { event: "deleted-event", heading: "The old plan" },
    "ROOT",
  ),
  register: node(
    "EventRegister",
    { event: meetup.slug, registerHeading: "Save your place at {event.title}" },
    "ROOT",
  ),
} as unknown as PageContent;

const published = (slug: string, title: string, content: unknown) => ({
  slug,
  title,
  description: "",
  content: content as PageContent,
  publishedAt: "2026-12-01T00:00:00.000Z",
});

/**
 * A visitor, signed out: the Event page drawn as `design` (the template's
 * own unless given), /launch-night with its picked blocks, and each event
 * by its address.
 */
async function visitor(page: Page, design?: unknown) {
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
      const event = events.find((each) => each.href === path);
      const answer: SitePage = event
        ? {
            page: published(
              eventPage.slug,
              eventPage.title,
              design ?? templateContent(eventPage),
            ),
            header: null,
            footer: null,
            path,
            events: { kind: "event", event, preview: false },
          }
        : {
            page: published("launch-night", "Launch night", launchNight),
            header: null,
            footer: null,
            path,
          };
      return route.fulfill({ json: answer });
    },
  );
  await page.route(/\/api\/events\/[^/?]+$/, (route) => {
    const slug = new URL(route.request().url()).pathname.split("/").pop();
    const event = events.find((each) => each.slug === slug);
    return event
      ? route.fulfill({ json: event })
      : route.fulfill({ status: 404, json: { error: "Not found" } });
  });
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

const heading = (page: Page, name: string) =>
  page.getByRole("heading", { name, exact: true });

test("the template's Event page shows the blocks an event has and hides the rest", async ({
  page,
}) => {
  await visitor(page);
  await page.goto(meetup.href);
  await expect(
    page.getByRole("heading", { name: meetup.title, level: 1 }),
  ).toBeVisible();
  for (const name of [
    "About",
    "Hosts and speakers",
    "Agenda",
    "Where",
    "Questions",
    "Refund policy",
    "Add to your calendar",
  ])
    await expect(heading(page, name)).toBeVisible();
  await expect(page.getByText("one thing they'd change")).toBeVisible();
  await expect(page.getByText("Ring the bell at the side door.")).toBeVisible();
  await expect(
    page.getByRole("complementary", { name: "Registration" }),
  ).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);

  // An online event with only its time: no empty sections, still a form.
  await page.goto(bare.href);
  await expect(
    page.getByRole("heading", { name: bare.title, level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByRole("complementary", { name: "Registration" }),
  ).toBeVisible();
  for (const name of [
    "About",
    "Hosts and speakers",
    "Agenda",
    "Questions",
    "Refund policy",
  ])
    await expect(heading(page, name)).toHaveCount(0);
  await expect(page.locator("[data-field-hidden]")).toHaveCount(0);

  // A cancelled one says so, and offers no calendar to add it to.
  await page.goto(cancelled.href);
  await expect(
    page.getByText("Everyone registered has been emailed."),
  ).toBeVisible();
  await expect(heading(page, "Add to your calendar")).toHaveCount(0);
  await expect(page.getByRole("timer")).toHaveCount(0);
});

test("the workshop design leads with a big date and a countdown, and Register jumps to the form", async ({
  page,
}) => {
  const workshop = eventStartingDesigns.find((each) => each.id === "workshop");
  await visitor(page, workshop?.content);
  await page.goto(meetup.href);
  await expect(
    page.getByRole("heading", { name: meetup.title, level: 1 }),
  ).toBeVisible();
  const day = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    timeZone: meetup.timeZone,
  }).format(new Date(meetup.startsAt));
  await expect(page.getByText(day, { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("timer")).toBeVisible();
  await expect(heading(page, "Your host")).toBeVisible();
  await page.getByRole("link", { name: "Register", exact: true }).click();
  await expect(page.getByLabel("Name", { exact: true })).toBeInViewport();
  expect(await overflowsSideways(page)).toBe(false);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("timer")).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);
});

test("the conference design puts the speakers first, as cards", async ({
  page,
}) => {
  const conference = eventStartingDesigns.find(
    (each) => each.id === "conference",
  );
  await visitor(page, conference?.content);
  await page.goto(meetup.href);
  const speakers = heading(page, "Speakers");
  await expect(speakers).toBeVisible();
  const cards = page.locator('.ev-hosts[data-look="cards"] > li');
  await expect(cards).toHaveCount(2);
  await expect(cards.first()).toContainText("Alex Chen");
  // Speakers, then the programme, then registration.
  const top = async (name: string) =>
    (await heading(page, name).boundingBox())?.y ?? 0;
  expect(await top("Speakers")).toBeLessThan(await top("Programme"));
  expect(await top("Programme")).toBeLessThan(await top("Save your place"));
  expect(await overflowsSideways(page)).toBe(false);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(cards.first()).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);
});

test("an event block on another page shows the event picked for it, and nothing for one that's gone", async ({
  page,
}) => {
  await visitor(page);
  await page.goto("/launch-night");
  await expect(heading(page, "Who's speaking")).toBeVisible();
  await expect(page.getByText("Sam Rivera")).toBeVisible();
  await expect(page.getByRole("timer")).toBeVisible();
  await expect(page.getByText("Doors in", { exact: true })).toBeVisible();
  await expect(heading(page, "The old plan")).toHaveCount(0);
  // Its words are the picked event's, not a field left as typed.
  await expect(
    heading(page, `Save your place at ${meetup.title}`),
  ).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);
});

test("a Register box on another page registers there and confirms in place", async ({
  page,
}) => {
  await visitor(page);
  const token = "tok_launch_0123456789abcdef";
  const made: EventRegistration = {
    id: `reg_${token}`,
    name: "Ana Reyes",
    email: "ana@example.com",
    status: "going",
    position: null,
    join: null,
    stream: null,
    event: meetup,
    canCancel: true,
    href: registrationHref(meetup.slug, token),
  };
  const sent: unknown[] = [];
  await page.route(`**/api/events/${meetup.slug}/register`, (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({
      json: { result: "registered", registration: made },
    });
  });
  await page.route(`**/api/event-registrations/${token}`, (route) =>
    route.fulfill({ json: made }),
  );
  await page.goto("/");
  await page.goto("/launch-night");
  const form = page.getByRole("complementary", { name: "Registration" });
  await form.getByLabel("Name", { exact: true }).fill("Ana Reyes");
  await form.getByLabel("Email", { exact: true }).fill("ana@example.com");
  await form.getByRole("button", { name: "Register" }).click();
  await expect.poll(() => sent.length).toBe(1);

  // Still on the page they were reading, the link added to its address,
  // and the box says they're going.
  await expect(page).toHaveURL(
    `/launch-night?registration=${encodeURIComponent(token)}`,
  );
  await expect(form.getByRole("status")).toHaveText("You're going");
  await expect(heading(page, "Who's speaking")).toBeVisible();

  // Back goes where they came from, past nothing.
  await page.goBack();
  await expect(page).toHaveURL("/");

  // The link opened again shows the same place on the same page.
  await page.goto(`/launch-night?registration=${encodeURIComponent(token)}`);
  await expect(form.getByRole("status")).toHaveText("You're going");
});

test("an event block picked on an event's page fills in its words from its own event", async ({
  page,
}) => {
  // A design for every event's page with Hosts picked to the meetup: on
  // the quick call's page it's still the meetup's.
  await visitor(page, {
    ROOT: node("Page", {}, null, ["hosts"]),
    hosts: node(
      "EventHosts",
      { event: meetup.slug, heading: "Speaking at {event.title}" },
      "ROOT",
    ),
  });
  await page.goto(bare.href);
  await expect(heading(page, `Speaking at ${meetup.title}`)).toBeVisible();
  await expect(page.getByText("Alex Chen")).toBeVisible();
  await expect(heading(page, `Speaking at ${bare.title}`)).toHaveCount(0);
});

/* The editor ------------------------------------------------------------- */

const stamp = "2026-12-10T10:00:00.000Z";
const draftEvent = publicEvent("pricing-workshop", "Pricing workshop", {
  hosts: [],
});
// Listed for the demo viewer, but not shown: a real event's words stay hidden.
const hiddenEvent = publicEvent("members-evening", "Members' evening");
const draft = {
  id: "page_launch",
  slug: "launch-night",
  title: "Launch night",
  description: "",
  status: "published" as const,
  hasUnpublishedChanges: false,
  publishedAt: stamp,
  updatedAt: stamp,
  updatedBy: "user_e2e",
  content: {
    ROOT: node("Page", {}, null, ["hosts"]),
    hosts: {
      ...node("EventHosts", { heading: "Who's speaking" }, "ROOT"),
      custom: { displayName: "Hosts" },
    },
  } as unknown as PageContent,
  access: null,
  accessFolder: null,
};

async function admin(page: Page, edited: typeof draft = draft) {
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
          createdAt: stamp,
          updatedAt: stamp,
        },
        user: {
          id: "user_e2e",
          name: "Grace",
          email: "admin@example.com",
          emailVerified: true,
          onboardedAt: stamp,
          role: "admin",
          createdAt: stamp,
          updatedAt: stamp,
        },
      },
    }),
  );
  await page.route(/\/api\/admin\/pages\/[^/]+$/, (route) => {
    if (route.request().method() === "PATCH")
      Object.assign(edited, route.request().postDataJSON());
    return route.fulfill({ json: edited });
  });
  await page.route("**/api/admin/event-pages/preview*", (route) => {
    const slug = new URL(route.request().url()).searchParams.get("event");
    const shown = slug === draftEvent.slug ? draftEvent : meetup;
    const preview: EventPreview = {
      events: [
        { event: meetup, published: true },
        { event: draftEvent, published: false },
        { event: hiddenEvent, published: true },
      ].map(({ event, published }) => ({
        slug: event.slug,
        title: event.title,
        startsAt: event.startsAt,
        timeZone: event.timeZone,
        published,
        cancelled: false,
        past: false,
      })),
      shown:
        slug === hiddenEvent.slug
          ? null
          : { event: shown, preview: shown === draftEvent },
    };
    return route.fulfill({ json: preview });
  });
}

test("an admin puts an event block on any page and picks its event", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "The editor's panels need a wide screen",
  );
  await admin(page);
  await page.goto(`/admin/pages/${draft.id}/edit`);
  // The first spec to open the editor waits for the dev server to build it;
  // with every worker busy that took longer than the default 5 seconds.
  await expect(page.getByRole("status")).toHaveText("Saved", {
    timeout: 15_000,
  });
  const canvas = page.locator(".page-editor-frame");

  // Nothing picked on a page with no event of its own: the sample.
  await expect(canvas.getByText(/This shows a sample event/)).toBeVisible();

  // The event blocks are in Insert, in their own group.
  await page.getByRole("tab", { name: "Insert" }).click();
  await expect(
    page.getByRole("button", { name: /^Event countdown/ }),
  ).toBeVisible();

  // Picking the draft: a note says it's a draft, and it has no hosts, so
  // the block shows faded with why it's hidden on the site.
  await page.getByRole("tab", { name: "Layers" }).click();
  await page
    .getByRole("navigation", { name: "Layers" })
    .getByRole("button", { name: /^Hosts/ })
    .click();
  const panel = page.getByRole("complementary", { name: "Style" });
  await panel.getByRole("combobox", { name: "Event", exact: true }).click();
  await page.getByRole("option", { name: /^Pricing workshop/ }).click();
  await expect
    .poll(() => draft.content.hosts?.props.event)
    .toBe(draftEvent.slug);
  await expect(canvas.getByText(/Pricing workshop is a draft/)).toBeVisible();
  await expect(canvas.locator("[data-field-hidden]")).toHaveAttribute(
    "title",
    "Hidden on the site: this event has no hosts.",
  );

  // The published one has hosts: shown as they'll be on the site.
  await panel.getByRole("combobox", { name: "Event", exact: true }).click();
  await page.getByRole("option", { name: /^Founders' meetup/ }).click();
  await expect(canvas.getByText("Alex Chen")).toBeVisible();
  await expect(canvas.locator("[data-field-hidden]")).toHaveCount(0);
  await expect(canvas.getByText(/is a draft/)).toHaveCount(0);
});

test("on an event's design a picked event says it's on every event's page", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "The editor's panels need a wide screen",
  );
  const design = {
    ...draft,
    id: "page_event",
    slug: eventPageSlugs.event,
    title: "Event",
    content: {
      ROOT: node("Page", {}, null, ["hosts"]),
      hosts: {
        ...node(
          "EventHosts",
          { event: meetup.slug, heading: "Who's speaking" },
          "ROOT",
        ),
        custom: { displayName: "Hosts" },
      },
    } as unknown as PageContent,
  };
  await admin(page, design);
  await page.goto(`/admin/pages/${design.id}/edit`);
  // As in the test above: the first editor may wait for the dev server.
  await expect(page.getByRole("status")).toHaveText("Saved", {
    timeout: 15_000,
  });
  const canvas = page.locator(".page-editor-frame");

  // Picked, and the very event being previewed: it looks like this page's
  // own, but it's that one on every event's page, so the editor says so.
  await expect(
    page.getByRole("button", { name: `Previewing: ${meetup.title}` }),
  ).toBeVisible();
  await expect(
    canvas.getByText(`Always shows ${meetup.title}, on every event's page.`),
  ).toBeVisible();

  // One the preview lists but won't show (as the demo viewer sees a real
  // event): it's there, just not here, so it isn't called gone.
  await page.getByRole("tab", { name: "Layers" }).click();
  await page
    .getByRole("navigation", { name: "Layers" })
    .getByRole("button", { name: /^Hosts/ })
    .click();
  const panel = page.getByRole("complementary", { name: "Style" });
  await panel.getByRole("combobox", { name: "Event", exact: true }).click();
  await page.getByRole("option", { name: /^Members' evening/ }).click();
  await expect
    .poll(() => design.content.hosts?.props.event)
    .toBe(hiddenEvent.slug);
  await expect(canvas.getByText("Can't show this event here.")).toBeVisible();
  await expect(canvas.getByText(/any more/)).toHaveCount(0);
});

test("a block pinned to a hidden draft event says it can't be shown, not that it's gone", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "The editor's panels need a wide screen",
  );
  const pinned = {
    ...draft,
    id: "page_pinned_draft",
    content: {
      ROOT: node("Page", {}, null, ["hosts"]),
      hosts: {
        ...node(
          "EventHosts",
          { event: draftEvent.slug, heading: "Who's speaking" },
          "ROOT",
        ),
        custom: { displayName: "Hosts" },
      },
    } as unknown as PageContent,
  };
  await admin(page, pinned);
  // Demo viewer / content editor preview: drafts aren't listed, and the
  // asked-for draft comes back marked `hidden: true` without leaking it.
  await page.route("**/api/admin/event-pages/preview*", (route) => {
    const slug = new URL(route.request().url()).searchParams.get("event");
    const preview: EventPreview = {
      events: [
        {
          slug: meetup.slug,
          title: "Hidden in the demo",
          startsAt: meetup.startsAt,
          timeZone: meetup.timeZone,
          published: true,
          cancelled: false,
          past: false,
        },
      ],
      shown: null,
      ...(slug === draftEvent.slug ? { hidden: true } : {}),
    };
    return route.fulfill({ json: preview });
  });
  await page.goto(`/admin/pages/${pinned.id}/edit`);
  await expect(page.getByRole("status")).toHaveText("Saved", {
    timeout: 15_000,
  });
  const canvas = page.locator(".page-editor-frame");
  await expect(canvas.getByText("Can't show this event here.")).toBeVisible();
  await expect(canvas.getByText(/any more/)).toHaveCount(0);

  await page.getByRole("tab", { name: "Layers" }).click();
  await page
    .getByRole("navigation", { name: "Layers" })
    .getByRole("button", { name: /^Hosts/ })
    .click();
  const panel = page.getByRole("complementary", { name: "Style" });
  await expect(
    panel.getByRole("combobox", { name: "Event", exact: true }),
  ).toContainText(`/events/${draftEvent.slug}: hidden`);
});
