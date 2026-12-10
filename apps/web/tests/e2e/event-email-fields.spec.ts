import { expect, type Page, test } from "@playwright/test";
import {
  type AccountEmailDesign,
  type EventPreview,
  emailTreeFromTemplateHtml,
  type PublicEvent,
} from "@repo/contracts";
import { signedIn } from "./email-editor-stubs";

// An event's fields in its emails (PRD 155, part E), against a stubbed
// API. An event's confirmation opens on the canvas filled in with the next
// upcoming event, named in its Previewing bar, and can be previewed with
// another; Personalise lists the event's fields under their groups, and
// typing "{{event." suggests them with their values. How each email is
// filled as it sends, and what a demo login sees, is tested against a
// database in apps/server (event-messages.test.ts,
// email-account-design.test.ts).
const now = "2026-12-10T10:00:00.000Z";
const canvas = (page: Page) => page.locator("[data-email-root]");

function publicEvent(
  slug: string,
  title: string,
  more: Partial<PublicEvent> = {},
): PublicEvent {
  return {
    id: `event_${slug}`,
    slug,
    title,
    summary: "",
    cover: null,
    startsAt: "2026-12-17T18:00:00.000Z",
    endsAt: "2026-12-17T21:00:00.000Z",
    timeZone: "Europe/London",
    status: "upcoming",
    place: "in_person",
    where: "The Old Library",
    category: "Meetup",
    tags: [],
    full: false,
    href: `/events/${slug}`,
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
    ...more,
  };
}

const evening = publicEvent("founders-evening", "Founders' evening", {
  doorsOpenAt: "2026-12-17T17:30:00.000Z",
});
const workshop = publicEvent("pricing-workshop", "Pricing workshop", {
  startsAt: "2026-12-22T15:00:00.000Z",
  endsAt: "2026-12-22T16:00:00.000Z",
});

const confirmation: AccountEmailDesign = {
  kind: "event",
  label: "Event",
  description:
    "A registration's confirmation, its reminders, a waitlist place, a cancellation or a new time.",
  variables: [
    { name: "name", label: "Their name", required: false },
    { name: "subject", label: "Subject", required: false },
    { name: "body", label: "The message", required: true },
    { name: "url", label: "The link", required: false },
    { name: "siteName", label: "Site name", required: false },
  ],
  draft: {
    design: emailTreeFromTemplateHtml(
      "<h1>{{event.title}}</h1><p>Hi {{name}}, doors open at {{event.doors}}.</p><p>{{body}}</p>",
    ),
    subject: "You're in",
    preheader: "",
    updatedAt: now,
  },
  live: "code",
  changed: false,
  footer: {
    reason: "You're getting this because you registered for an event.",
    links: [],
  },
  sample: {
    values: {
      name: "Sam",
      subject: "You're in",
      body: "See you there.",
      url: "https://acme.example/r",
      siteName: "Acme",
    },
    message: { body: "See you there." },
  },
  publishedAt: null,
  publishedBy: null,
};

/** The confirmation's API, and the events it can be previewed with. */
async function stubConfirmation(page: Page) {
  const previews: Record<string, unknown>[] = [];
  const tests: Record<string, unknown>[] = [];
  const api = "**/api/admin/email/templates/event/design";
  await page.route(api, (route) =>
    route.request().method() === "PUT"
      ? route.fulfill({ json: { updatedAt: new Date().toISOString() } })
      : route.fulfill({ json: confirmation }),
  );
  await page.route(`${api}/preview`, (route) => {
    previews.push(route.request().postDataJSON());
    return route.fulfill({
      json: { subject: "You're in", html: "<p>Drawn</p>", bytes: 4000 },
    });
  });
  await page.route(`${api}/test`, (route) => {
    tests.push(route.request().postDataJSON());
    return route.fulfill({ json: { to: "admin@example.com" } });
  });
  const emailApi = "**/api/admin/emails/account%3Aevent";
  await page.route(`${emailApi}/comments`, (route) =>
    route.fulfill({ json: { threads: [] } }),
  );
  await page.route(`${emailApi}/versions`, (route) =>
    route.fulfill({ json: { versions: [], keep: 50 } }),
  );
  await page.route("**/api/admin/event-pages/preview*", (route) => {
    const slug = new URL(route.request().url()).searchParams.get("event");
    const shown = slug === workshop.slug ? workshop : evening;
    const preview: EventPreview = {
      events: [evening, workshop].map(
        ({ slug, title, startsAt, timeZone }) => ({
          slug,
          title,
          startsAt,
          timeZone,
          published: true,
          cancelled: false,
          past: false,
        }),
      ),
      shown: { event: shown, preview: false },
    };
    return route.fulfill({ json: preview });
  });
  return { previews, tests };
}

test("an event's confirmation is filled in with the next event, and previews with another", async ({
  page,
}) => {
  await signedIn(page, "admin");
  const { previews } = await stubConfirmation(page);
  await page.goto("/admin/email/templates/event");

  // The next upcoming event fills its fields in, named over the canvas.
  const previewing = page.locator("[data-event-preview-bar]");
  await expect(
    previewing.getByRole("button", { name: "Previewing: Founders' evening" }),
  ).toBeVisible();
  const title = canvas(page).locator('[data-email-slot="event.title"]');
  await expect(title).toHaveText("Founders' evening");
  await expect(
    canvas(page).locator('[data-email-slot="event.doors"]'),
  ).toHaveText("17:30");
  // The server draws it with the same event.
  await expect
    .poll(
      () =>
        (previews.at(-1)?.fields as Record<string, string> | undefined)?.[
          "event.title"
        ],
    )
    .toBe("Founders' evening");
  // Only the fields it uses go with it: an event's description or its
  // calendar link can be long.
  expect(
    Object.keys((previews.at(-1)?.fields as object | undefined) ?? {}).sort(),
  ).toEqual(["event.doors", "event.title"]);

  // Another event: chosen in the bar, kept in the address. One with no
  // doors time shows that field's name, faded.
  await previewing
    .getByRole("button", { name: "Previewing: Founders' evening" })
    .click();
  await page.getByRole("option", { name: /Pricing workshop/ }).click();
  await expect(page).toHaveURL(/[?&]event=pricing-workshop/);
  await expect(title).toHaveText("Pricing workshop");
  await expect(
    canvas(page).locator('[data-email-slot="event.doors"]'),
  ).toHaveText("Doors open");

  // Personalise: the email's own values, then the event's under their
  // groups, each with its value.
  await page.getByRole("button", { name: "Insert", exact: true }).click();
  const when = page.locator('[data-email-variable="event.when"]');
  await expect(when).toContainText("When");
  await expect(when).toContainText("22");
  await expect(page.locator('[data-email-variable="name"]')).toBeVisible();
  await expect(page.locator('[data-email-variable="event.cover"]')).toHaveCount(
    0,
  );
  await expect(page.locator("[data-personalise-group]")).toHaveText([
    "Event",
    "When",
    "Where",
    "Places and price",
    "Hosts",
    "Pictures",
    "Links",
  ]);
});

test("typing {{event. in an event's email suggests its fields with their values", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "The subject line and Send me a test need a wide screen");
  await signedIn(page, "admin");
  const { tests } = await stubConfirmation(page);
  await page.goto("/admin/email/templates/event");
  await expect(
    canvas(page).locator('[data-email-slot="event.title"]'),
  ).toHaveText("Founders' evening");

  const suggested = page.getByRole("listbox", { name: "Fields" });
  const subject = page.getByRole("textbox", { name: "Subject", exact: true });
  await subject.fill("You're in: ");
  await subject.pressSequentially("{{event.wh");
  const first = suggested.getByRole("option").first();
  await expect(first).toContainText("When");
  await expect(first).toContainText("17 Dec");
  await subject.press("Tab");
  await expect(subject).toHaveValue("You're in: {{event.when}}");

  // A word for a field finds it too: "venue" lists Venue among Where's.
  await subject.pressSequentially(" {{event.");
  await expect(suggested.getByRole("option")).not.toHaveCount(0);
  await subject.pressSequentially("ven");
  await expect(first).toContainText("Venue");
  await subject.press("Escape");

  // A test goes with the event the canvas shows.
  await page.getByRole("button", { name: "Send me a test" }).click();
  await expect.poll(() => tests.length).toBe(1);
  expect(
    (tests[0]?.fields as Record<string, string> | undefined)?.["event.title"],
  ).toBe("Founders' evening");
  // The fields of the draft it sends, its saved subject's too, and no more.
  expect(
    Object.keys((tests[0]?.fields as object | undefined) ?? {}).sort(),
  ).toEqual(["event.doors", "event.title", "event.when"]);
});
