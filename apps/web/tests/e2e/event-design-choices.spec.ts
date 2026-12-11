import { expect, type Page, test } from "@playwright/test";
import type {
  AdminCommunityEvent,
  EventDesignList,
  EventPreview,
  PageContent,
  PublicEvent,
} from "@repo/contracts";
import { signedIn } from "./email-editor-stubs";

// Several event page designs (PRD 155, part C), against a stubbed API.
// Admin → Events → Designs draws each design filled in with the next
// event, says how many events use it, and sets the default, duplicates,
// renames and deletes one (naming the events that move to the default);
// New design starts from the default and opens in the page editor. An
// event's Page design card shows its design, chooses another or Default,
// and opens the design in the editor previewing this event. The demo
// viewer sees both and changes nothing. What the server does with each is
// tested against a database in apps/server (event-designs.test.ts).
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
  startsAt: "2026-12-17T18:00:00.000Z",
  endsAt: "2026-12-17T21:00:00.000Z",
  timeZone: "Europe/London",
  status: "upcoming",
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

const shown: PublicEvent = {
  id: event.id,
  slug: "founders-supper",
  title: "Founders' supper",
  summary: "",
  cover: null,
  startsAt: event.startsAt,
  endsAt: event.endsAt,
  timeZone: event.timeZone,
  status: "upcoming",
  place: "in_person",
  where: "1 High Street, London",
  category: "",
  tags: [],
  full: false,
  href: "/events/founders-supper",
  audience: "anyone",
  description: "",
  doorsOpenAt: null,
  venue: null,
  online: null,
  hosts: [],
  agenda: [],
  faqs: [],
  refundPolicy: "",
  capacity: null,
  going: 0,
  placesLeft: null,
  registration: { open: true, reason: null },
  tickets: null,
  replay: null,
  repeats: null,
  calendar: { ics: "#", google: "#", outlook: "#" },
  updatedAt: now,
};

const user = (id: string, title: string) => ({
  id,
  title,
  startsAt: "2026-12-22T18:00:00.000Z",
  timeZone: "Europe/London",
});

function designList(): EventDesignList {
  return {
    designs: [
      {
        id: "page_event",
        slug: "events/event",
        title: "Event page",
        published: true,
        updatedAt: now,
        isDefault: true,
        uses: 0,
        events: [],
      },
      {
        id: "page_workshop",
        slug: "events/event/workshop",
        title: "Workshop",
        published: true,
        updatedAt: now,
        isDefault: false,
        uses: 2,
        events: [
          user("ev_pricing", "Pricing workshop"),
          user("ev_copy", "Copy clinic"),
        ],
      },
      {
        id: "page_conference",
        slug: "events/event/conference",
        title: "Conference",
        published: false,
        updatedAt: now,
        isDefault: false,
        uses: 0,
        events: [],
      },
    ],
    following: 5,
    starters: [],
  };
}

/** A design's draft: its name over the event's title. */
function draftOf(id: string, title: string, slug: string) {
  const layer = (
    resolvedName: string,
    props: Record<string, unknown>,
    parent: string | null,
    nodes: string[] = [],
  ) => ({
    type: { resolvedName },
    isCanvas: nodes.length > 0,
    props,
    displayName: resolvedName,
    custom: {},
    hidden: false,
    nodes,
    linkedNodes: {},
    parent,
  });
  return {
    page: {
      slug,
      title,
      description: "",
      content: {
        ROOT: layer("Page", {}, null, ["name", "title"]),
        name: layer("Text", { text: `${title} design`, tag: "p" }, "ROOT"),
        title: layer("Text", { text: "{event.title}", tag: "h2" }, "ROOT"),
      } as unknown as PageContent,
      publishedAt: now,
    },
    header: null,
    footer: null,
    id,
  };
}

type Call = { method: string; path: string; body: unknown };

async function stubDesigns(page: Page, role: "admin" | "viewer") {
  await signedIn(page, role);
  const calls: Call[] = [];
  let list = designList();
  let current = { ...event };
  const record = (route: Parameters<Parameters<Page["route"]>[1]>[0]) => {
    const request = route.request();
    calls.push({
      method: request.method(),
      path: new URL(request.url()).pathname,
      body: request.postDataJSON(),
    });
  };
  await page.route("**/api/admin/community/events", (route) =>
    route.fulfill({
      json: {
        events: [current],
        hosts: [{ id: "user_e2e", name: "Grace" }],
        courses: [],
        timeZone: "Europe/London",
      },
    }),
  );
  await page.route("**/api/admin/event-pages", (route) =>
    route.fulfill({ json: { event: true, list: true } }),
  );
  await page.route("**/api/admin/event-pages/preview*", (route) => {
    const preview: EventPreview = {
      events: [
        {
          slug: shown.slug,
          title: shown.title,
          startsAt: shown.startsAt,
          timeZone: shown.timeZone,
          published: true,
          cancelled: false,
          past: false,
        },
      ],
      shown: { event: shown, preview: false },
    };
    return route.fulfill({ json: preview });
  });
  await page.route("**/api/admin/design/pages/*/draft", (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-2);
    const design = list.designs.find((each) => each.id === id);
    return route.fulfill(
      design
        ? { json: draftOf(design.id, design.title, design.slug) }
        : { status: 404, json: { error: { message: "Not found" } } },
    );
  });
  await page.route("**/api/admin/event-designs", (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: list });
    record(route);
    return route.fulfill({
      json: {
        id: "page_new",
        slug: "events/event/talks",
        title: "Talks",
      },
    });
  });
  await page.route("**/api/admin/event-designs/**", (route) => {
    record(route);
    const method = route.request().method();
    const id = new URL(route.request().url()).pathname.split("/")[4] ?? "";
    if (method === "DELETE") {
      const gone = list.designs.find((each) => each.id === id);
      list = {
        ...list,
        designs: list.designs.filter((each) => each.id !== id),
        following: list.following + (gone?.events.length ?? 0),
      };
      return route.fulfill({ json: { moved: gone?.events ?? [] } });
    }
    if (method === "PUT")
      list = {
        ...list,
        designs: list.designs.map((each) => ({
          ...each,
          isDefault: each.id === id,
        })),
      };
    if (method === "PATCH") {
      const { title } = route.request().postDataJSON() as { title: string };
      list = {
        ...list,
        designs: list.designs.map((each) =>
          each.id === id ? { ...each, title } : each,
        ),
      };
    }
    if (method === "POST")
      return route.fulfill({
        json: {
          id: "page_copy",
          slug: "events/event/workshop-copy",
          title: "Workshop (copy)",
        },
      });
    return route.fulfill({ json: list });
  });
  await page.route("**/api/admin/events/*/design", (route) => {
    record(route);
    const { designId } = route.request().postDataJSON() as {
      designId: string | null;
    };
    current = { ...current, designId };
    return route.fulfill({ json: { designId, dates: 1 } });
  });
  return calls;
}

test("Admin → Events → Designs: drawn with the next event, set as default, renamed, duplicated and deleted", async ({
  page,
}) => {
  const calls = await stubDesigns(page, "admin");
  await page.goto("/admin/events");
  await page.getByRole("radio", { name: "Designs" }).click();
  await expect(page).toHaveURL(/tab=designs/);
  const designs = page.locator("[data-event-designs]");
  const card = (name: string) =>
    designs.getByRole("listitem", { name, exact: true });
  const actions = async (name: string) => {
    await page.getByRole("button", { name: `${name} actions` }).click();
    return page.getByRole("menu");
  };

  // Each design, drawn with the next event; the default first.
  await expect(designs.getByRole("listitem")).toHaveCount(3);
  await expect(designs.getByRole("listitem").first()).toHaveAccessibleName(
    "Event page",
  );
  await expect(card("Event page")).toContainText("Default");
  await expect(card("Event page")).toContainText("5 events on Default");
  await expect(card("Workshop")).toContainText("2 events");
  await expect(card("Conference")).toContainText("Draft");
  const drawn = card("Workshop").locator("[data-draft-preview]");
  await expect(drawn.getByText("Workshop design")).toBeAttached();
  await expect(drawn.getByText("Founders' supper")).toBeAttached();

  // A draft can't be the default.
  let menu = await actions("Conference");
  await expect(
    menu.getByRole("menuitem", { name: /Set as default/ }),
  ).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Escape");

  // Set as default; the default can't be deleted.
  menu = await actions("Workshop");
  await menu.getByRole("menuitem", { name: "Set as default" }).click();
  await expect(card("Workshop")).toContainText("Default");
  expect(calls.at(-1)).toMatchObject({
    method: "PUT",
    path: "/api/admin/event-designs/page_workshop/default",
  });
  menu = await actions("Workshop");
  await expect(menu.getByRole("menuitem", { name: /^Delete/ })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await menu.getByRole("menuitem", { name: "Duplicate" }).click();
  await expect(page.getByText("Duplicated as Workshop (copy)")).toBeVisible();
  expect(calls.at(-1)).toMatchObject({
    method: "POST",
    path: "/api/admin/event-designs/page_workshop/duplicate",
  });
  // The Event page stays, the default or not.
  menu = await actions("Event page");
  await expect(
    menu.getByRole("menuitem", { name: "Delete (the Event page stays)" }),
  ).toHaveAttribute("aria-disabled", "true");
  await menu.getByRole("menuitem", { name: "Set as default" }).click();
  await expect(card("Event page")).toContainText("Default");

  // Renamed.
  menu = await actions("Conference");
  await menu.getByRole("menuitem", { name: "Rename" }).click();
  const rename = page.getByRole("dialog", { name: "Rename design" });
  await rename.getByLabel("Name").fill("Big conference");
  await rename.getByRole("button", { name: "Rename" }).click();
  await expect(rename).toBeHidden();
  await expect(card("Big conference")).toBeVisible();
  expect(calls.at(-1)).toMatchObject({
    method: "PATCH",
    path: "/api/admin/event-designs/page_conference",
    body: { title: "Big conference" },
  });

  // Deleted: the dialog names the events that move to the default.
  menu = await actions("Workshop");
  await menu.getByRole("menuitem", { name: "Delete" }).click();
  const confirm = page.getByRole("alertdialog", { name: "Delete Workshop?" });
  await expect(confirm).toContainText(
    "2 events use it and will show the default, Event page, instead",
  );
  const moving = confirm.getByRole("list", {
    name: "Events moving to the default",
  });
  await expect(moving).toContainText("Pricing workshop");
  await expect(moving).toContainText("Copy clinic");
  await confirm.getByRole("button", { name: "Delete design" }).click();
  await expect(
    page.getByText("Deleted Workshop: 2 events moved to the default"),
  ).toBeVisible();
  await expect(card("Workshop")).toHaveCount(0);
  expect(calls.at(-1)).toMatchObject({
    method: "DELETE",
    path: "/api/admin/event-designs/page_workshop",
  });

  // New design: from the default, opened in the editor.
  await page.getByRole("button", { name: "New design" }).click();
  const create = page.getByRole("dialog", { name: "New event design" });
  await expect(create).toContainText("It starts as a copy of Event page");
  await create.getByRole("button", { name: "Create and edit" }).click();
  await expect(create.getByText("Enter a name")).toBeVisible();
  await create.getByLabel("Name").fill("Talks");
  await create.getByRole("button", { name: "Create and edit" }).click();
  await expect(page).toHaveURL(/\/admin\/pages\/page_new\/edit/);
  expect(calls.at(-1)).toMatchObject({
    method: "POST",
    path: "/api/admin/event-designs",
    body: { title: "Talks" },
  });
});

test("an event's Page design card chooses its design and opens it previewing this event", async ({
  page,
}) => {
  const calls = await stubDesigns(page, "admin");
  await page.goto(`/admin/events/${event.id}`);
  const card = page.locator("[data-event-design-card]");
  const select = card.getByLabel("Design");
  await expect(select).toHaveValue("");
  await expect(select.locator("option").first()).toHaveText(
    "Default (Event page)",
  );
  // The Event page isn't offered by name: Default offers it.
  await expect(select.locator("option")).toHaveText([
    "Default (Event page)",
    "Workshop",
    "Conference (draft)",
  ]);
  // The default, drawn with this event. A preview draws near the screen,
  // and on a phone the card is below the fold.
  await card.scrollIntoViewIfNeeded();
  await expect(
    card.locator("[data-draft-preview]").getByText("Event page design"),
  ).toBeAttached();
  await expect(
    card.locator("[data-draft-preview]").getByText("Founders' supper"),
  ).toBeAttached();
  await expect(card.getByRole("link", { name: "Edit design" })).toHaveAttribute(
    "href",
    "/admin/pages/page_event/edit?event=founders-supper",
  );
  await expect(card.getByRole("link", { name: /Preview/ })).toHaveAttribute(
    "href",
    "/events/founders-supper",
  );

  // Chosen: saved at once, on its own.
  await select.selectOption({ label: "Workshop" });
  await expect(
    page.getByText("This event uses Workshop now", { exact: true }),
  ).toBeVisible();
  expect(calls.at(-1)).toEqual({
    method: "PUT",
    path: `/api/admin/events/${event.id}/design`,
    body: { designId: "page_workshop", following: false },
  });
  await expect(select).toHaveValue("page_workshop");
  await expect(card.getByRole("link", { name: "Edit design" })).toHaveAttribute(
    "href",
    "/admin/pages/page_workshop/edit?event=founders-supper",
  );
  // A draft design: the event shows the default until it's published.
  await select.selectOption({ label: "Conference (draft)" });
  await expect(card).toContainText(
    "Conference is a draft: this event shows Event page until it's published.",
  );
  // Edit design opens the draft, to finish it.
  await expect(card.getByRole("link", { name: "Edit design" })).toHaveAttribute(
    "href",
    "/admin/pages/page_conference/edit?event=founders-supper",
  );
  // Back to Default.
  await select.selectOption({ label: "Default (Event page)" });
  await expect(
    page.getByText("This event uses the default now", { exact: true }),
  ).toBeVisible();
  expect(calls.at(-1)?.body).toEqual({ designId: null, following: false });
});

test("the demo viewer sees the designs and an event's design, and changes neither", async ({
  page,
}) => {
  await stubDesigns(page, "viewer");
  await page.goto("/admin/events?tab=designs");
  const designs = page.locator("[data-event-designs]");
  await expect(designs.getByRole("listitem")).toHaveCount(3);
  await expect(page.getByRole("button", { name: "New design" })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Workshop actions" }),
  ).toHaveCount(0);

  await page.goto(`/admin/events/${event.id}`);
  const card = page.locator("[data-event-design-card]");
  await expect(card.getByLabel("Design")).toBeDisabled();
  await expect(card.getByRole("link", { name: "Edit design" })).toBeVisible();
});
