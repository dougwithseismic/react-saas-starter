import { expect, type Page, test } from "@playwright/test";
import type { EventPreview, PageContent, PublicEvent } from "@repo/contracts";
import { stubShell } from "./shell";

// The Event page designed with the event's fields (PRD 155, part A),
// against a stubbed API: Previewing draws it with any event, Insert field
// puts a field in some words, and a button's link comes from the event.

const now = "2026-12-10T10:00:00.000Z";

const node = (
  type: string,
  props: Record<string, unknown>,
  parent: string | null,
  nodes: string[] = [],
) => ({
  type: { resolvedName: type },
  isCanvas: nodes.length > 0 || type === "Stack",
  props,
  displayName: type,
  custom: {},
  parent,
  hidden: false,
  nodes,
  linkedNodes: {},
});

const content = {
  ROOT: node("Page", {}, null, ["hero"]),
  hero: node("Stack", {}, "ROOT", ["title", "doors", "register"]),
  title: node("Heading", { text: "{event.title}" }, "hero"),
  doors: node("Text", { text: "Doors open {event.doors}" }, "hero"),
  register: node(
    "Button",
    { label: "Save your place", href: "{event.register}" },
    "hero",
  ),
} as unknown as PageContent;

const draft = {
  id: "page_event",
  slug: "events/event",
  title: "Event",
  description: "",
  status: "published" as const,
  hasUnpublishedChanges: false,
  publishedAt: now,
  updatedAt: now,
  updatedBy: "user_e2e",
  content,
  access: null,
  accessFolder: null,
};

function publicEvent(
  slug: string,
  title: string,
  more: Partial<PublicEvent>,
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

async function adminEventPage(page: Page) {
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
  const asked: (string | null)[] = [];
  await page.route(/\/api\/admin\/pages\/[^/]+$/, (route) => {
    if (route.request().method() === "PATCH")
      Object.assign(draft, route.request().postDataJSON());
    return route.fulfill({ json: draft });
  });
  await page.route("**/api/admin/event-pages/preview*", (route) => {
    const slug = new URL(route.request().url()).searchParams.get("event");
    asked.push(slug);
    const shown = slug === workshop.slug ? workshop : evening;
    const preview: EventPreview = {
      events: [
        { ...evening, published: true, cancelled: false, past: false },
        { ...workshop, published: false, cancelled: false, past: false },
      ].map(
        ({ slug, title, startsAt, timeZone, published, cancelled, past }) => ({
          slug,
          title,
          startsAt,
          timeZone,
          published,
          cancelled,
          past,
        }),
      ),
      shown: { event: shown, preview: shown === workshop },
    };
    return route.fulfill({ json: preview });
  });
  return { asked };
}

test("an admin designs the Event page with the event's fields and previews it with a draft", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "The editor's panels need a wide screen",
  );
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const { asked } = await adminEventPage(page);
  await page.goto(`/admin/pages/${draft.id}/edit`);
  await expect(page.getByRole("status")).toHaveText("Saved");
  const canvas = page.locator(".page-editor-frame");

  // The next upcoming published event fills the design in.
  await expect(
    canvas.getByRole("heading", { name: "Founders' evening" }),
  ).toBeVisible();
  // The layer, not its field: an empty field shows its name ("Doors open").
  const doors = canvas
    .locator(":has(> .site-field)")
    .filter({ hasText: /^Doors open/ });
  await expect(doors).not.toHaveAttribute("data-field-hidden", /.*/);

  // Previewing with the draft: no doors time, so that line is hidden.
  await page
    .getByRole("button", { name: "Previewing: Founders' evening" })
    .click();
  await page.getByRole("combobox", { name: "Search events" }).fill("pricing");
  await page.getByRole("option", { name: /^Pricing workshop/ }).click();
  await expect(page).toHaveURL(/[?&]event=pricing-workshop/);
  await expect(
    canvas.getByRole("heading", { name: "Pricing workshop" }),
  ).toBeVisible();
  await expect(doors).toHaveAttribute("data-field-hidden", "true");
  await expect(doors).toHaveAttribute(
    "title",
    "Hidden on the site: this event has no doors time.",
  );
  expect(asked).toContain("pricing-workshop");

  // Insert field puts the event's title where the caret is.
  const layers = page.getByRole("navigation", { name: "Layers" });
  await layers.getByRole("button", { name: /^Text/ }).first().click();
  const panel = page.getByRole("complementary", { name: "Style" });
  const words = panel.getByRole("textbox", { name: "Text", exact: true });
  // The caret at the end of the words, as clicking there leaves it.
  await words.click();
  await words.evaluate((field: HTMLTextAreaElement) =>
    field.setSelectionRange(field.value.length, field.value.length),
  );
  await panel.getByRole("button", { name: "Insert a field into text" }).click();
  // Each field shows what it holds for the event being previewed.
  const title = page.getByRole("option", { name: /^Title/ });
  await expect(title).toContainText("Pricing workshop");
  await title.click();
  await expect
    .poll(() => draft.content.doors?.props.text)
    .toBe("Doors open {event.doors} {event.title}");

  // Typing { suggests fields; Enter puts the one chosen in.
  await words.press("End");
  await words.pressSequentially(" {pri");
  const suggested = page.getByRole("listbox", { name: "Fields" });
  await expect(suggested.getByRole("option").first()).toContainText("Price");
  await words.press("Enter");
  await expect(suggested).toBeHidden();
  await expect(words).toHaveValue(
    "Doors open {event.doors} {event.title} {event.price}",
  );
  await words.blur();
  await expect
    .poll(() => draft.content.doors?.props.text)
    .toBe("Doors open {event.doors} {event.title} {event.price}");

  // A field an event doesn't have says which one was meant, and fixes it.
  await words.fill("Doors open {event.name}");
  await words.blur();
  await expect(panel.getByText(/Did you mean Title\?/)).toBeVisible();
  await panel.getByRole("button", { name: "Use Title instead" }).click();
  await expect
    .poll(() => draft.content.doors?.props.text)
    .toBe("Doors open {event.title}");

  // The button's link comes from the event.
  await layers
    .getByRole("button", { name: /^Button/ })
    .first()
    .click();
  await expect(
    panel.getByRole("combobox", { name: "Link to: kind" }),
  ).toHaveText("From the event");
  await expect(panel.getByRole("combobox", { name: "Link field" })).toHaveText(
    "Register or tickets",
  );
  // Previewing saved nothing.
  expect(draft.content.title?.props.text).toBe("{event.title}");
  expect(errors).toEqual([]);
});
