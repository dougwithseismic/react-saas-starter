import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import {
  type AdminCommunityEvent,
  type CommunityEventAttendees,
  type EventFeedbackLink,
  type EventFeedbackSummary,
  type EventMessage,
  type EventMessageAudience,
  emailTreeFromMarkdown,
} from "@repo/contracts";
import { signedIn } from "./email-editor-stubs";
import { stubShell } from "./shell";

// Running an event, part C2 (PRD 147), against a stubbed API. An admin
// writes to an event's attendees from People: the message opens on the
// email canvas as itself, who gets it is chosen beside it and counted, and
// Send goes once. People shows how it went. An attendee's links from the
// emails, "How was it?" and "stop these", work with no sign-in. What's
// sent, to whom and once is tested against a database in apps/server
// (event-messages.test.ts).
const now = "2026-12-09T10:00:00.000Z";
const startsAt = "2026-12-20T18:00:00.000Z";
const endsAt = "2026-12-20T21:00:00.000Z";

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
  startsAt,
  endsAt,
  timeZone: "Europe/London",
  status: "upcoming",
  place: "in_person",
  address: "1 High Street, London",
  online: null,
  host: { id: "user_e2e", name: "Grace", image: null },
  capacity: 40,
  going: 2,
  maybe: 0,
  waitlist: 0,
  rsvp: null,
  position: null,
  canRsvp: true,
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

const tiers = [
  { id: "tier_vip", name: "VIP" },
  { id: "tier_std", name: "Standard" },
];

const attendees: CommunityEventAttendees = {
  attendees: [
    {
      userId: null,
      registrationId: null,
      ticket: { id: "t1", tier: "VIP", code: "K7QX-29PD", answers: [] },
      newsletter: false,
      name: "Ana Reyes",
      email: "ana@example.com",
      rsvp: "going",
      at: now,
      came: null,
      feedback: null,
    },
    {
      userId: null,
      registrationId: null,
      ticket: { id: "t2", tier: "Standard", code: "M3RT-88KD", answers: [] },
      newsletter: false,
      name: "Bo Baker",
      email: "bo@example.com",
      rsvp: "going",
      at: now,
      came: null,
      feedback: { score: 5, comment: "Loved the talks" },
    },
  ],
};

const feedback: EventFeedbackSummary = {
  count: 2,
  average: 4.5,
  scores: [0, 0, 0, 1, 1],
  answers: [
    { name: "Bo Baker", score: 5, comment: "Loved the talks", at: now },
    { name: "Ana Reyes", score: 4, comment: "", at: now },
  ],
};

/** The event, its People tab and its messages, as the server keeps them. */
async function stubEvent(page: Page) {
  const saves: Record<string, unknown>[] = [];
  const sends: Record<string, unknown>[] = [];
  const messages: EventMessage[] = [];
  const api = `/api/admin/events/${event.id}`;
  let stamp = 0;
  const next = () => new Date(Date.parse(now) + ++stamp * 1000).toISOString();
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
    `**/api/admin/community/events/${event.id}/attendees`,
    (route) => route.fulfill({ json: attendees }),
  );
  await page.route(`**${api}/feedback`, (route) =>
    route.fulfill({ json: feedback }),
  );
  await page.route(`**${api}/messages`, (route) => {
    if (route.request().method() === "POST") {
      const made: EventMessage = {
        id: `msg_${messages.length + 1}`,
        eventId: event.id,
        subject: event.title,
        preheader: "",
        design: emailTreeFromMarkdown(
          `# ${event.title}\n\nSunday 20 December, 6pm, ${event.address}`,
        ),
        audience: { tierIds: [], in: null },
        status: "draft",
        recipients: 0,
        sent: 0,
        skipped: 0,
        failed: 0,
        sentAt: null,
        sentBy: null,
        updatedBy: "Grace",
        createdAt: now,
        updatedAt: now,
      };
      messages.unshift(made);
      return route.fulfill({ json: made });
    }
    return route.fulfill({
      json: { messages: messages.map(({ design: _, ...rest }) => rest) },
    });
  });
  await page.route(`**${api}/messages/reach`, (route) => {
    const audience = route.request().postDataJSON() as EventMessageAudience;
    return route.fulfill({
      json: { people: audience.tierIds.length ? 1 : 2, left: 0, tiers },
    });
  });
  await page.route(`**${api}/messages/preview`, (route) =>
    route.fulfill({ json: { html: "<html><body>Drawn</body></html>" } }),
  );
  await page.route(`**${api}/messages/msg_*`, (route) => {
    const id = route.request().url().split("/").pop() ?? "";
    const index = messages.findIndex((each) => each.id === id);
    const message = messages[index];
    if (!message) return route.fulfill({ status: 404, json: {} });
    if (route.request().method() === "PUT") {
      const { baseUpdatedAt, ...patch } = route.request().postDataJSON();
      saves.push({ ...patch, baseUpdatedAt });
      if (baseUpdatedAt !== message.updatedAt)
        return route.fulfill({
          status: 409,
          json: { message: "It changed elsewhere" },
        });
      messages[index] = { ...message, ...patch, updatedAt: next() };
    }
    return route.fulfill({ json: messages[index] });
  });
  await page.route(`**${api}/messages/msg_*/test`, (route) =>
    route.fulfill({ json: { sentTo: ["admin@example.com"] } }),
  );
  await page.route(`**${api}/messages/msg_*/send`, (route) => {
    const id = route.request().url().split("/").at(-2) ?? "";
    const index = messages.findIndex((each) => each.id === id);
    const message = messages[index];
    if (!message) return route.fulfill({ status: 404, json: {} });
    const body = route.request().postDataJSON();
    sends.push(body);
    const people = message.audience.tierIds.length ? 1 : 2;
    messages[index] = {
      ...message,
      status: "sent",
      recipients: people,
      sent: people,
      sentAt: now,
      sentBy: "Grace",
      updatedAt: next(),
    };
    return route.fulfill({ json: messages[index] });
  });
  return { saves, sends, messages };
}

const canvas = (page: Page) => page.locator("[data-email-root]");

/** With SHOTS_DIR set: the page, named for the project it ran in. */
async function shot(page: Page, name: string) {
  const dir = process.env.SHOTS_DIR;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.waitForTimeout(300);
  const project = test.info().project.name;
  await page.screenshot({
    path: join(dir, `${name}-${project}.png`),
    fullPage: true,
  });
}

test("an admin emails an event's attendees from People, on the email canvas", async ({
  page,
  isMobile,
}) => {
  await signedIn(page, "admin");
  const { saves, sends } = await stubEvent(page);
  await page.goto(`/admin/events/${event.id}?tab=people`);

  // People: what attendees said after it, and its messages, none yet.
  const how = page.getByTestId("event-feedback");
  await expect(how).toContainText("4.5 of 5");
  await expect(how).toContainText("from 2 people");
  await expect(how).toContainText("“Loved the talks”");
  await expect(page.getByTestId("said")).toHaveText(
    "Said 5 of 5: “Loved the talks”",
  );
  const card = page.getByTestId("event-messages");
  await expect(card).toContainText("No messages yet.");
  await shot(page, "people");

  // A new message opens as itself on the canvas, with its own footer.
  await card.getByRole("button", { name: "Email attendees" }).click();
  await expect(page).toHaveURL(`/admin/events/${event.id}/messages/msg_1`);
  await expect(
    canvas(page).getByText("Founders' supper").first(),
  ).toBeVisible();
  await expect(canvas(page)).toContainText(
    "You're getting this because you have a place at Founders' supper.",
  );

  // Who gets it, beside the email: everyone, then only VIPs.
  if (!isMobile) {
    const who = page.locator("[data-event-message-audience]");
    await expect(who.locator("[data-event-message-reach]")).toContainText(
      "Goes to 2 people",
    );
    await who.getByRole("checkbox", { name: "VIP" }).click();
    await expect(who.locator("[data-event-message-reach]")).toContainText(
      "Goes to 1 person",
    );
    await expect(who).toContainText("Everyone with a VIP ticket.");
    await shot(page, "editor-who-gets-it");
    await expect
      .poll(() =>
        saves.some(
          (save) =>
            JSON.stringify(save.audience) ===
            JSON.stringify({ tierIds: ["tier_vip"], in: null }),
        ),
      )
      .toBe(true);
  }

  // Send asks first, with the count, and goes once.
  await page.getByRole("button", { name: "Send", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Send to the attendees" });
  await expect(dialog).toContainText("You can't unsend it.");
  await expect(dialog).toContainText(
    isMobile
      ? "every attendee at Founders' supper"
      : "everyone with a VIP ticket at Founders' supper",
  );
  await shot(page, "send-dialog");
  const people = isMobile ? "2 people" : "1 person";
  await dialog.getByRole("button", { name: `Send to ${people}` }).click();
  await expect(page.getByText(`Sent. It's going to ${people}.`)).toBeVisible();
  expect(sends).toHaveLength(1);
  // It's kept as it went: no Send now.
  await expect(
    page.getByRole("button", { name: "Send", exact: true }),
  ).toHaveCount(0);
  await shot(page, "sent-results");
});

test("an attendee says how it was from the email's link, with no sign-in", async ({
  page,
}) => {
  await stubShell(page);
  const token = "ZXZ0X3N1cHBlcg.c2lnbmF0dXJl";
  const answers: Record<string, unknown>[] = [];
  let link: EventFeedbackLink = {
    event: {
      title: "Founders' supper",
      when: "Sunday 20 December, 6:00pm to 9:00pm (London time)",
      href: "/events/founders-supper",
    },
    score: null,
    comment: "",
  };
  await page.route(`**/api/event-feedback/${token}`, (route) => {
    if (route.request().method() === "PUT") {
      const input = route.request().postDataJSON();
      answers.push(input);
      link = {
        ...link,
        score: input.score,
        comment: input.comment ?? link.comment,
      };
    }
    return route.fulfill({ json: link });
  });
  await page.route("**/api/event-feedback/broken*", (route) =>
    route.fulfill({ status: 404, json: { message: "That link isn't valid" } }),
  );

  // The score in the link is shown chosen, but nothing is kept until a
  // click: mail scanners open every link.
  await page.goto(`/feedback/${token}?score=4`);
  await expect(
    page.getByRole("heading", { name: "How was Founders' supper?" }),
  ).toBeVisible();
  const good = page.getByRole("button", { name: "4 · Good" });
  await expect(good).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByText("Tap your score to send it, or add a word first."),
  ).toBeVisible();
  await shot(page, "feedback-opened");
  expect(answers).toEqual([]);

  // A click on it keeps it.
  await good.click();
  await expect(
    page.getByText("Thanks, we've kept your score. You can change it here."),
  ).toBeVisible();
  expect(answers).toEqual([{ score: 4 }]);

  // Then anything to add, sent with it.
  await page.getByLabel("Anything to add?").fill("More time for questions");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Sent. Thank you.")).toBeVisible();
  await shot(page, "feedback");
  expect(answers.at(-1)).toEqual({
    score: 4,
    comment: "More time for questions",
  });

  // Or words first: "Send my score" keeps the link's score with them.
  link = { ...link, score: null, comment: "" };
  answers.length = 0;
  await page.goto(`/feedback/${token}?score=5`);
  await page.getByLabel("Anything to add?").fill("Loved it");
  await page.getByRole("button", { name: "Send my score" }).click();
  await expect(page.getByText("Sent. Thank you.")).toBeVisible();
  expect(answers).toEqual([{ score: 5, comment: "Loved it" }]);

  // A link cut short says so.
  await page.goto("/feedback/broken");
  await expect(
    page.getByRole("heading", { name: "This link doesn't work" }),
  ).toBeVisible();
});

test("an attendee stops an event's messages from the email's link", async ({
  page,
}) => {
  await stubShell(page);
  const stops: unknown[] = [];
  await page.route("**/api/event-messages/stop", (route) => {
    stops.push(route.request().postDataJSON());
    return route.fulfill({
      json: { email: "ana@example.com", event: "Founders' supper" },
    });
  });
  await page.goto("/email/events?token=c3RvcC1hbmEtc3VwcGVy.c2ln");
  await expect(
    page.getByRole("heading", { name: "Stop messages about this event?" }),
  ).toBeVisible();
  await shot(page, "stop-ask");
  await page.getByRole("button", { name: "Stop these messages" }).click();
  await expect(page.getByRole("heading", { name: "Stopped" })).toBeVisible();
  await expect(page.getByText("ana@example.com")).toBeVisible();
  await shot(page, "stopped");
  expect(stops).toEqual([{ token: "c3RvcC1hbmEtc3VwcGVy.c2ln" }]);

  // No token: nothing to stop.
  await page.goto("/email/events");
  await expect(
    page.getByRole("heading", { name: "This link doesn't work" }),
  ).toBeVisible();
});
