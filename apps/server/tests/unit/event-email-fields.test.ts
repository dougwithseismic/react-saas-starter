/*
 * An event's fields in its emails (PRD 155, part E): `{{event.when}}` and
 * the rest of part A's fields, filled per event with the page's formatting,
 * links absolute, and blank (never braces) for what the event hasn't got or
 * a name that isn't a field.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  accountEmailSlots,
  calendarLinks,
  checkoutEmailSlots,
  communityEventLimits,
  type EmailTree,
  emailEnvelopeProblems,
  emailKindNames,
  emailTemplateProblem,
  emailTreeBuilder,
  emailTreeProblems,
  emailTreeRoot,
  emailTreeView,
  emailVariablePattern,
  eventEmailFields,
  eventEmailValueMax,
  eventEmailValues,
  eventEmailValuesSchema,
  eventEmailValuesUsed,
  eventFields,
  eventMessageSlots,
  fillEventFields,
  fillEventFieldsInTree,
  hiddenEventEmailValues,
  nearEventEmailField,
  type PublicEvent,
  usesEventFields,
} from "@repo/contracts";
import { readEnvironment } from "../../src/config/env.js";
import { createEmailSender } from "../../src/modules/auth/email.js";
import { setTemplateEdits } from "../../src/modules/email/edits.js";
import { fakeTransport } from "../../src/modules/email/transport.js";

const event: PublicEvent = {
  id: "e1",
  slug: "founders-evening",
  title: "Founders' *evening*",
  summary: "Talks, then drinks.",
  cover: { src: "/site/talk.webp", alt: "A talk" },
  startsAt: "2026-12-17T18:00:00.000Z",
  endsAt: "2026-12-17T21:00:00.000Z",
  timeZone: "Europe/London",
  status: "upcoming",
  place: "in_person",
  where: "The Old Library",
  category: "Meetup",
  tags: ["founders"],
  full: false,
  href: "/events/founders-evening",
  audience: "anyone",
  description: "Three **short** talks.\n\nBring a question.",
  doorsOpenAt: null,
  venue: {
    name: "The Old Library",
    address: "12 High Street, London",
    mapUrl: "",
    directions: "",
    accessibility: "Step-free entrance.",
  },
  online: null,
  hosts: [{ name: "Sam Rivera", line: "Host", photo: null }],
  agenda: [],
  faqs: [],
  refundPolicy: "",
  capacity: 60,
  going: 24,
  placesLeft: 36,
  registration: { open: true, reason: null },
  tickets: null,
  replay: null,
  repeats: null,
  calendar: {
    ics: "/api/events/founders-evening.ics",
    google: "https://calendar.google.com/x",
    outlook: "#",
  },
  updatedAt: "2026-12-10T00:00:00.000Z",
};
const origin = "https://acme.test/";

test("every field but the pictures is an email's, from part A's one list", () => {
  assert.deepEqual(
    eventEmailFields.map((field) => field.key),
    eventFields
      .filter((field) => field.kind !== "image")
      .map((field) => field.key),
  );
  const names = emailKindNames("event");
  assert.ok(names.includes("event.title"));
  assert.ok(names.includes("event.when"));
  assert.ok(!names.includes("event.cover"));
  assert.ok(!emailKindNames("resetPassword").includes("event.title"));
  // A dotted name is one value's name.
  assert.deepEqual(
    [
      ..."{{event.when}} {{ first_name }} {{siteName}}".matchAll(
        emailVariablePattern,
      ),
    ].map((match) => match[1]),
    ["event.when", "siteName"],
  );
});

test("an event's values: words as words, links absolute, and blank for what it hasn't got", () => {
  const values = eventEmailValues(event, origin);
  assert.equal(values["event.title"], "Founders' *evening*");
  assert.equal(
    values["event.description"],
    // An email's words are one paragraph: the description's Markdown as
    // its plain words.
    "Three short talks. Bring a question.",
  );
  assert.equal(
    values["event.url"],
    "https://acme.test/events/founders-evening",
  );
  assert.equal(
    values["event.register"],
    "https://acme.test/events/founders-evening#register",
  );
  assert.equal(
    values["event.calendarFile"],
    "https://acme.test/api/events/founders-evening.ics",
  );
  assert.equal(values["event.googleCalendar"], "https://calendar.google.com/x");
  // A map the venue hasn't got: blank, not a link to nowhere.
  assert.equal(values["event.map"], "");
  assert.equal(values["event.doors"], "");
  assert.match(values["event.when"] ?? "", /17/);
  assert.equal(values["event.cover"], undefined);
  assert.equal(eventEmailValuesSchema.safeParse(values).success, true);
  assert.equal(
    eventEmailValuesSchema.safeParse({ first_name: "Sam" }).success,
    false,
  );

  const hidden = hiddenEventEmailValues("Hidden in the demo");
  assert.equal(hidden["event.title"], "Hidden in the demo");
  assert.equal(hidden["event.url"], "");
});

test("filling: a field the event hasn't got, or a name that isn't one, arrives blank", () => {
  const values = eventEmailValues(event, origin);
  assert.equal(
    fillEventFields(
      "{{event.title}} at {{ event.where }}{{event.nope}}, {{first_name}}",
      values,
    ),
    "Founders' *evening* at The Old Library, {{first_name}}",
  );
  // In a text's Markdown, the value's own marks are escaped.
  assert.equal(
    fillEventFields("**{{event.title}}**", values, true),
    "**Founders' \\*evening\\***",
  );
  assert.equal(usesEventFields({ text: "{{ event.when }}" }), true);
  assert.equal(usesEventFields("{{first_name}}"), false);

  const { tree, add } = emailTreeBuilder();
  const band = add("EmailSection", emailTreeRoot);
  add("EmailHeading", band, { text: "{{event.title}}", level: "h1" });
  add("EmailText", band, { text: "Doors {{event.doors}}." });
  add("EmailButton", band, { label: "Register", href: "{{event.register}}" });
  const filled = JSON.stringify(
    fillEventFieldsInTree(tree as EmailTree, values),
  );
  assert.match(filled, /"text":"Founders' \*evening\*"/);
  assert.match(filled, /"text":"Doors \."/);
  assert.match(filled, /founders-evening#register/);
  assert.doesNotMatch(filled, /\{\{/);
});

test("checks: an event's email can hold its fields and link to one; a typo is named", () => {
  const { tree, add } = emailTreeBuilder();
  const band = add("EmailSection", emailTreeRoot);
  add("EmailText", band, { text: "Hi {{first_name}}, {{event.when}}." });
  add("EmailButton", band, { label: "Register", href: "{{event.register}}" });
  assert.deepEqual(emailTreeProblems(tree as EmailTree, eventMessageSlots), []);

  add("EmailText", band, { text: "At {{event.titel}}." });
  add("EmailButton", band, { label: "Book", href: "{{event.title}}" });
  const messages = emailTreeProblems(tree as EmailTree, eventMessageSlots).map(
    (problem) => problem.message,
  );
  assert.ok(
    messages.includes(
      "{{event.titel}} isn't one of an event's fields, so it would arrive blank. Did you mean {{event.title}}?",
    ),
    messages.join("\n"),
  );
  // Only a link field can be a button's whole link.
  assert.ok(messages.some((message) => message.includes('"Book" links to')));

  // An account email that isn't about an event doesn't hold them.
  const { tree: reset, add: addReset } = emailTreeBuilder();
  addReset("EmailText", addReset("EmailSection", emailTreeRoot), {
    text: "{{event.title}}",
  });
  assert.ok(
    emailTreeProblems(
      reset as EmailTree,
      accountEmailSlots("resetPassword"),
    ).some((problem) =>
      problem.message.includes("isn't one of this email's values"),
    ),
  );
  assert.equal(
    emailTemplateProblem("event", {
      subject: "{{event.title}}",
      preview: "",
      content: {
        type: "doc",
        content: [
          { type: "paragraph", content: [{ type: "text", text: "{{body}}" }] },
        ],
      },
    }),
    null,
  );
});

test("values as long as an event's go with a preview or test: a 20,000-character description, a Cyrillic event's calendar link", () => {
  // The longest description an event can have, as its words.
  const long: PublicEvent = {
    ...event,
    description: "Three short talks. ".repeat(1100).slice(0, 20_000),
  };
  assert.equal(long.description.length, communityEventLimits.description);
  const longValues = eventEmailValues(long, origin);
  assert.ok((longValues["event.description"]?.length ?? 0) > 19_000);
  assert.equal(eventEmailValuesSchema.safeParse(longValues).success, true);

  // A Cyrillic one: its Google Calendar link percent-encodes the title,
  // a 1,500-character excerpt and the address, six characters a letter.
  const words = "Три коротких доклада, потом вопросы. ";
  const title = "Вечер основателей ".repeat(8).slice(0, 140);
  const address = "Москва, Тверская улица, 12. ".repeat(11).slice(0, 300);
  const cyrillic: PublicEvent = {
    ...event,
    title,
    description: words.repeat(600).slice(0, 20_000),
    venue: event.venue && { ...event.venue, address },
  };
  cyrillic.calendar = {
    ics: event.calendar.ics,
    ...calendarLinks({
      id: cyrillic.id,
      title,
      description: cyrillic.description,
      startsAt: cyrillic.startsAt,
      endsAt: cyrillic.endsAt,
      location: address,
      url: `${origin}events/founders-evening`,
    }),
  };
  const values = eventEmailValues(cyrillic, origin);
  const google = values["event.googleCalendar"] ?? "";
  // Twice the 5,000 a value was capped at.
  assert.ok(google.length > 9_000, `${google.length}`);
  assert.ok(google.length < eventEmailValueMax);
  assert.equal(eventEmailValuesSchema.safeParse(values).success, true);

  // What a canvas sends: only the fields its words use.
  const { tree, add } = emailTreeBuilder();
  const band = add("EmailSection", emailTreeRoot);
  add("EmailText", band, { text: "Doors {{ event.doors }}." });
  add("EmailButton", band, {
    label: "Add to Google Calendar",
    href: "{{event.googleCalendar}}",
  });
  assert.deepEqual(
    Object.keys(
      eventEmailValuesUsed(values, {
        subject: "{{event.title}}",
        preheader: "{{event.start_time}}",
        design: tree as EmailTree,
      }),
    ).sort(),
    ["event.doors", "event.googleCalendar", "event.title"],
  );
  assert.deepEqual(
    eventEmailValuesUsed(values, { subject: "Hello", preheader: "" }),
    {},
  );

  // Filled in, they're drawn whole, though a saved design's text holds
  // 5,000 characters and a link 2,000.
  add("EmailText", band, { text: "{{event.description}}" });
  const view = emailTreeView(fillEventFieldsInTree(tree as EmailTree, values))
    .flatMap((section) => section.blocks)
    .map((block) => ("props" in block ? block.props : {}));
  assert.ok(
    view.some(
      (props) =>
        "href" in props && props.href === google && google.length > 2000,
    ),
  );
  assert.ok(
    view.some(
      (props) => "text" in props && props.text === values["event.description"],
    ),
  );
  assert.ok((values["event.description"]?.length ?? 0) > 5000);
});

test("a field's name can hold _, digits and -: checked and blanked like any other", () => {
  const values = eventEmailValues(event, origin);
  assert.equal(
    fillEventFields(
      "{{event.start_time}}|{{ event.day2 }}|{{event.start-time}}|{{event.title}}",
      values,
    ),
    "|||Founders' *evening*",
  );
  assert.deepEqual(
    [
      ..."{{event.start_time}} {{event.day2}} {{event.start-time}}".matchAll(
        emailVariablePattern,
      ),
    ].map((match) => match[1]),
    ["event.start_time", "event.day2", "event.start-time"],
  );
  assert.equal(
    eventEmailValuesSchema.safeParse({ "event.start_time": "" }).success,
    true,
  );

  const { tree, add } = emailTreeBuilder();
  const band = add("EmailSection", emailTreeRoot);
  add("EmailText", band, { text: "Starts {{event.start_time}}." });
  add("EmailButton", band, { label: "Map", href: "{{event.map_link}}" });
  const messages = emailTreeProblems(tree as EmailTree, eventMessageSlots).map(
    (problem) => problem.message,
  );
  assert.ok(
    messages.includes(
      "{{event.start_time}} isn't one of an event's fields, so it would arrive blank. Did you mean {{event.starts}}?",
    ),
    messages.join("\n"),
  );
  assert.ok(
    messages.includes(
      "{{event.map_link}} isn't one of an event's fields, so it would arrive blank. Did you mean {{event.map}}?",
    ),
    messages.join("\n"),
  );
  // Only a link field can be a button's whole link.
  assert.ok(messages.some((message) => message.includes('"Map" links to')));
  assert.equal(nearEventEmailField("event.places_left"), "event.placesLeft");
  assert.equal(nearEventEmailField("event.day2"), "event.day");
  assert.equal(nearEventEmailField("event.cover_photo"), undefined);
});

test("a value an email isn't given: blank or braces, as that email sends it", () => {
  const problem = (
    text: string,
    slots = accountEmailSlots("resetPassword"),
  ) => {
    const { tree, add } = emailTreeBuilder();
    add("EmailText", add("EmailSection", emailTreeRoot), { text });
    return emailTreeProblems(tree as EmailTree, slots).find((each) =>
      each.message.startsWith("{{"),
    )?.message;
  };
  // Account mail reads `{{event.title}}` and blanks it; it can't read
  // `{{first_name}}`, which stays as typed.
  assert.equal(
    problem("{{event.title}}"),
    "{{event.title}} isn't one of this email's values, so it would arrive blank. It can use {{name}}, {{url}}, {{siteName}}.",
  );
  assert.equal(
    problem("{{first_name}}"),
    "{{first_name}} isn't one of this email's values, so it would arrive as braces. It can use {{name}}, {{url}}, {{siteName}}.",
  );
  // A message to attendees fills its first name and the event's fields;
  // anything else stays as braces.
  assert.match(
    problem("{{url}}", eventMessageSlots) ?? "",
    /^\{\{url\}\} isn't one of this email's values, so it would arrive as braces\. It can use \{\{first_name\}\}, its event's fields/,
  );
});

test("the subject and preview text are checked for values too", () => {
  const envelope = {
    subject: "Reminder: {{event.titel}}",
    preheader: "Hi {{first_name}}, {{event.when}} {{nope}}",
  };
  assert.deepEqual(
    emailEnvelopeProblems(envelope, eventMessageSlots).map((each) => [
      each.field,
      each.message,
    ]),
    [
      [
        "subject",
        "The subject: {{event.titel}} isn't one of an event's fields, so it would arrive blank. Did you mean {{event.title}}?",
      ],
      [
        "preheader",
        "The preview text: {{nope}} isn't one of this email's values, so it would arrive as braces. It can use {{first_name}}, its event's fields, like {{event.title}}.",
      ],
    ],
  );
  assert.deepEqual(
    emailEnvelopeProblems(
      { subject: "Reset {{event.title}}", preheader: "" },
      accountEmailSlots("resetPassword"),
    ).map((each) => each.message),
    [
      "The subject: {{event.title}} isn't one of this email's values, so it would arrive blank. It can use {{name}}, {{url}}, {{siteName}}.",
    ],
  );
  assert.deepEqual(
    emailEnvelopeProblems(
      { subject: "{{event.title}} at {{event.venue}}", preheader: "" },
      accountEmailSlots("ticket"),
    ),
    [],
  );
  // An email whose subject isn't filled so isn't checked: an abandoned
  // checkout's, as before.
  assert.deepEqual(emailEnvelopeProblems(envelope, checkoutEmailSlots), []);
});

const env = readEnvironment({
  DATABASE_URL: "postgres://localhost/test",
  BETTER_AUTH_SECRET: "a".repeat(32),
  BETTER_AUTH_URL: "http://localhost:4300",
  APP_ORIGIN: "http://localhost:4300",
  APP_NAME: "Acme",
  RESEND_API_KEY: "re_test_key",
  RESEND_WEBHOOK_SECRET: "whsec_dGVzdA==",
  EMAIL_FROM: "Acme <hello@mail.acme.test>",
});

test("a send reads the event's fields only when its design holds one", async (t) => {
  t.after(() => setTemplateEdits(null));
  const transport = fakeTransport();
  const send = createEmailSender(env, transport);
  let reads = 0;
  const fields = async () => {
    reads++;
    return eventEmailValues(event, origin);
  };
  const message = {
    kind: "event" as const,
    email: "sam@example.com",
    name: "Sam",
    subject: "You're in",
    body: "See you there.",
    url: "http://localhost:4300/r",
  };
  const edit = (text: string) => ({
    subject: "{{event.title}}: you're in",
    preview: "",
    content: {
      type: "doc" as const,
      content: [{ type: "paragraph", content: [{ type: "text", text }] }],
    },
  });

  setTemplateEdits(async () =>
    edit("{{body}} Doors {{event.doors}}{{event.nope}}, {{event.when}}."),
  );
  await send(message, { fields });
  // The template in code holds none: nothing is read.
  await send(message, { fields, edit: null });

  const [filled, inCode] = transport.sent();
  assert.equal(reads, 1);
  assert.equal(filled?.subject, "Founders' *evening*: you're in");
  assert.match(filled?.text ?? "", /Doors , /);
  assert.doesNotMatch(`${filled?.text}${filled?.html}`, /\{\{/);
  assert.notEqual(inCode?.subject, filled?.subject);

  // A lookup that fails is worth trying again.
  await assert.rejects(
    send(message, {
      fields: () => Promise.reject(new Error("down")),
    }),
    (error: { retryable?: boolean }) => error.retryable === true,
  );
});
