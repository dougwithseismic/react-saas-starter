import assert from "node:assert/strict";
import test from "node:test";
import {
  emailTreeFromMarkdown,
  type FlowInput,
  newsletterSettingsSchema,
} from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { flowJobs } from "../../src/modules/automations/flow-engine.js";
import { createAutomationFlows } from "../../src/modules/automations/flows.js";
import { createCommunityEvents } from "../../src/modules/community/events.js";
import { createCommunity } from "../../src/modules/community/service.js";
import { setTemplateEdits } from "../../src/modules/email/edits.js";
import { createEmailTemplates } from "../../src/modules/email/templates.js";
import { fakeTransport } from "../../src/modules/email/transport.js";
import {
  feedbackToken,
  readFeedbackToken,
} from "../../src/modules/events/follow-up.js";
import {
  eventStopToken,
  readEventStopToken,
} from "../../src/modules/events/messages.js";
import { createEvents } from "../../src/modules/events/service.js";
import { recordingEmail, testEmailEnv } from "../fixtures/email.js";
import { testIp } from "./client-ip.js";

/*
 * Running an event (PRD 147, part C2), against a database (never Stripe,
 * never Resend): messages to its attendees designed on the email canvas
 * and sent through the newsletter's provider (the whole event or a tier,
 * who was let in or not, leaving out suppressed addresses and anyone who
 * stopped them, from the copy the admin saw), reminders and a new time to
 * ticket holders once per address, the after-event email (thanks with a
 * "How was it?" for who came, sorry we missed you for who didn't) and the
 * answers it collects, and automations started by buying a ticket and by
 * being let in. The clock is the test's; mail goes to fake transports.
 */

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;

const minute = 60_000;
const hour = 60 * minute;

test("event messages, reminders, the after-event email and its triggers", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
  });
  const mailEnv = { ...env, ...testEmailEnv };
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const secret = env.BETTER_AUTH_SECRET;

  let clock = Date.now();
  const now = () => new Date(clock);
  const later = (ms: number) => {
    clock += ms;
  };
  // The newsletter's provider: messages and automations' emails.
  const transport = fakeTransport();
  // Account mail, rendered for real: reminders and the after-event email.
  const account = recordingEmail(mailEnv);
  const events = createEvents(db, {
    origin: env.APP_ORIGIN,
    siteName: env.APP_NAME,
    secret,
    sendEmail: account.send,
    emailReady: true,
    now,
    newsletter: { transport: () => transport, block: async () => null },
  });
  const community = createCommunity(db);
  const communityEvents = createCommunityEvents(db, { community, now });
  const flows = createAutomationFlows(db, mailEnv, {
    transport: () => transport,
    block: async () => null,
    sendEmail: account.send,
    now,
  });
  const auth = createAuth(db, env);
  const app = createApp(
    db,
    auth,
    env,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    events,
  );

  const users: string[] = [];
  const eventIds: string[] = [];
  const emails: string[] = [];
  const [settingsBefore] = await db
    .select()
    .from(schema.newsletterSettings)
    .where(eq(schema.newsletterSettings.id, "newsletter"));
  const resetFlows = async () => {
    await db.delete(schema.automationFlows);
    await db
      .delete(schema.jobRuns)
      .where(inArray(schema.jobRuns.name, Object.values(flowJobs)));
  };

  async function call(
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
  ) {
    return app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        [CLIENT_IP_HEADER]: testIp(),
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function ok(response: Response, status = 200): Promise<Json> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json();
  }
  async function signup(name: string, role?: string) {
    const response = await auth.api.signUpEmail({
      body: {
        email: `${name}-${suffix}@example.com`,
        name: `${name} ${suffix}`,
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    users.push(result.user.id);
    if (role)
      await db
        .update(schema.user)
        .set({ role })
        .where(eq(schema.user.id, result.user.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, result.user.id));
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return {
      cookie,
      id: result.user.id as string,
      email: result.user.email as string,
      name: result.user.name as string,
    };
  }
  const address = (handle: string) => {
    const email = `${handle}-${suffix}@example.com`;
    emails.push(email);
    return email;
  };
  const automation = (
    name: string,
    trigger: FlowInput["trigger"],
  ): FlowInput => ({
    name,
    description: "",
    trigger,
    conditions: [],
    repeat: false,
    steps: [
      {
        id: "hello",
        type: "email",
        subject: `${name} for {{first_name}}`,
        preheader: "",
        body: "Hi {{first_name}}",
      },
    ],
  });
  const runsOf = async (flowId: string) =>
    (
      await db
        .select({ email: schema.automationFlowRuns.email })
        .from(schema.automationFlowRuns)
        .where(eq(schema.automationFlowRuns.flowId, flowId))
    )
      .map((row) => row.email)
      .sort();
  const accountMailTo = (email: string) =>
    account.sent.filter((message) => message.email === email);
  const human = { elapsedMs: 8_000 };

  try {
    // The warm-up's cap counts every test's sends today: off here (its
    // own test is in event-messages-sending.test.ts).
    const sendingSettings = {
      settings: {
        ...newsletterSettingsSchema.parse(settingsBefore?.settings ?? {}),
        warmup: false,
      },
      pausedAt: null,
      pausedReason: null,
    };
    await db
      .insert(schema.newsletterSettings)
      .values({ id: "newsletter", ...sendingSettings })
      .onConflictDoUpdate({
        target: schema.newsletterSettings.id,
        set: sendingSettings,
      });
    const admin = await signup("c2-admin", "admin");
    const viewer = await signup("c2-viewer", "viewer");
    const member = await signup("c2-member");
    // Ann has an account with her address confirmed; Bo and Cy don't.
    const ann = await signup("ann");
    await db
      .update(schema.user)
      .set({ emailVerified: true })
      .where(eq(schema.user.id, ann.id));
    const bo = address("bo");
    const cy = address("cy");
    emails.push(ann.email);

    // Automations listening before anything happens: the first tick
    // starts each source's cursor.
    await resetFlows();
    await flows.tick();
    const actor = { id: admin.id, agent: false };

    const slug = `c2-${suffix}`;
    const startsAt = new Date(clock + 20 * hour);
    const event = await ok(
      await call("POST", "/api/admin/community/events", admin.cookie, {
        audience: "anyone",
        slug,
        title: `Night ${suffix}`,
        summary: "An evening of talks.",
        startsAt: startsAt.toISOString(),
        endsAt: new Date(startsAt.getTime() + 3 * hour).toISOString(),
        timeZone: "Europe/London",
        place: "in_person",
        venueName: "The Hall",
        address: "1 High Street, London",
        capacity: 20,
      }),
      201,
    );
    eventIds.push(event.id);
    const saved = await ok(
      await call("PUT", `/api/admin/events/${event.id}/tickets`, admin.cookie, {
        baseUpdatedAt: null,
        tiers: [
          { name: "Free", price: 0 },
          { name: "Crew", price: 0 },
        ],
        settings: {
          groupDiscount: null,
          bookingFee: null,
          transfers: true,
          cancellation: null,
          questions: [],
        },
      }),
    );
    const [freeTier, crewTier] = saved.tiers.map(
      (tier: Json) => tier.id as string,
    );

    const bought = await flows.create(
      actor,
      automation("Bought", { type: "ticket_bought", eventId: event.id }),
    );
    const boughtElsewhere = await flows.create(
      actor,
      automation("Bought elsewhere", {
        type: "ticket_bought",
        eventId: "evt-somewhere-else",
      }),
    );
    const checkedIn = await flows.create(
      actor,
      automation("Checked in", { type: "ticket_checked_in", eventId: null }),
    );
    const attended = await flows.create(
      actor,
      automation("Attended", { type: "event_attended" }),
    );
    for (const flow of [bought, boughtElsewhere, checkedIn, attended])
      await flows.turn(actor, flow.id, { on: true });

    // Ann, signed in, takes two (hers and Bo's), Cy one on the crew tier.
    assert.equal(
      (
        await ok(
          await call("POST", `/api/events/${slug}/checkout`, ann.cookie, {
            lines: [{ tierId: freeTier, quantity: 2 }],
            buyer: { name: "Ann Archer", email: ann.email },
            attendees: [
              { name: "Ann Archer" },
              { name: "Bo Baker", email: bo },
            ],
            ...human,
          }),
        )
      ).kind,
      "free",
    );
    await ok(
      await call("POST", `/api/events/${slug}/checkout`, undefined, {
        lines: [{ tierId: crewTier, quantity: 1 }],
        buyer: { name: "Cy Cooper", email: cy },
        attendees: [{ name: "Cy Cooper" }],
        ...human,
      }),
    );
    const held = await db
      .select()
      .from(schema.eventTickets)
      .where(eq(schema.eventTickets.eventId, event.id));
    const ticketOf = (email: string) => {
      const found = held.find((row) => row.email === email);
      assert.ok(found, email);
      return found;
    };
    assert.ok(held.every((row) => row.issuedAt?.getTime() === clock));
    account.sent.length = 0;

    /* "Buys a ticket": once per holder, confirmed addresses only --------- */

    // Ann's is her account's; Bo's and Cy's addresses were only typed.
    later(minute);
    await flows.tick();
    assert.deepEqual(await runsOf(bought.id), [ann.email]);
    assert.deepEqual(await runsOf(boughtElsewhere.id), []);
    assert.deepEqual(await runsOf(checkedIn.id), []);

    /* Messages to attendees ---------------------------------------------- */

    const messagesUrl = `/api/admin/events/${event.id}/messages`;
    assert.equal((await call("GET", messagesUrl)).status, 401);
    assert.equal((await call("GET", messagesUrl, member.cookie)).status, 403);
    assert.equal((await call("POST", messagesUrl, viewer.cookie)).status, 403);
    assert.deepEqual(await ok(await call("GET", messagesUrl, admin.cookie)), {
      messages: [],
    });
    const draft = await ok(await call("POST", messagesUrl, admin.cookie));
    assert.equal(draft.subject, event.title);
    assert.equal(draft.status, "draft");
    assert.deepEqual(draft.audience, { tierIds: [], in: null });
    assert.match(JSON.stringify(draft.design), /The Hall/);
    const messageUrl = `${messagesUrl}/${draft.id}`;

    // Who it reaches: everyone, a tier, who was let in (nobody yet). The
    // demo can count too, since counting writes nothing.
    const reach = (audience: Json, cookie = admin.cookie) =>
      call("POST", `${messagesUrl}/reach`, cookie, audience);
    const everyone = await ok(await reach({ tierIds: [], in: null }));
    assert.equal(everyone.people, 3);
    assert.equal(everyone.left, 0);
    assert.deepEqual(
      everyone.tiers.map((tier: Json) => tier.name),
      ["Free", "Crew"],
    );
    assert.equal(
      (await ok(await reach({ tierIds: [crewTier], in: null }))).people,
      1,
    );
    assert.equal((await ok(await reach({ tierIds: [], in: "yes" }))).people, 0);
    assert.equal(
      (await ok(await reach({ tierIds: [], in: null }, viewer.cookie))).people,
      3,
    );

    // Saving: from the copy it was made from, and only this event's tiers.
    assert.equal(
      (
        await call("PUT", messageUrl, admin.cookie, {
          baseUpdatedAt: new Date(0).toISOString(),
          subject: "Stale",
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await call("PUT", messageUrl, admin.cookie, {
          baseUpdatedAt: draft.updatedAt,
          audience: { tierIds: ["tier-of-another-event"], in: null },
        })
      ).status,
      400,
    );
    const edited = await ok(
      await call("PUT", messageUrl, admin.cookie, {
        baseUpdatedAt: draft.updatedAt,
        subject: "Doors at six, {{first_name}}",
        preheader: "Bring your ticket to {{event.venue}}",
      }),
    );
    assert.equal(edited.subject, "Doors at six, {{first_name}}");
    assert.ok(edited.updatedAt > draft.updatedAt);
    assert.equal(edited.updatedBy, admin.name);
    // The demo sees it, without who wrote it.
    const seen = await ok(await call("GET", messageUrl, viewer.cookie));
    assert.notEqual(seen.updatedBy, admin.name);
    assert.equal(
      (
        await call("PUT", messageUrl, viewer.cookie, {
          baseUpdatedAt: edited.updatedAt,
          subject: "Demo",
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await call("POST", `${messageUrl}/send`, viewer.cookie, {
          baseUpdatedAt: edited.updatedAt,
        })
      ).status,
      403,
    );

    // Drawn as it would arrive, and sent to the admin as a test.
    const preview = await ok(
      await call("POST", `${messagesUrl}/preview`, viewer.cookie, {
        subject: edited.subject,
        preheader: edited.preheader,
        design: edited.design,
      }),
    );
    assert.match(preview.html, /The Hall/);
    assert.match(
      preview.html,
      /You&#x27;re getting this because you have a place at|You're getting this because you have a place at/,
    );
    // The event's fields (PRD 155, part E): filled from the event, blank
    // for what it hasn't got or a name that isn't one; hidden from the
    // read-only demo, as the events admin hides the event's title.
    const withFields = {
      subject: "{{event.title}} starts at {{event.starts}}",
      preheader: "At {{event.venue}}",
      design: emailTreeFromMarkdown(
        "Doors{{event.doors}}{{event.nope}} at {{event.address}}.",
      ),
    };
    const filled = await ok(
      await call("POST", `${messagesUrl}/preview`, admin.cookie, withFields),
    );
    assert.ok(filled.html.includes(`Night ${suffix}`));
    assert.match(filled.html, /Doors at 1 High Street, London\./);
    assert.doesNotMatch(filled.html, /\{\{|Hidden in the demo/);
    const hidden = await ok(
      await call("POST", `${messagesUrl}/preview`, viewer.cookie, withFields),
    );
    assert.ok(!hidden.html.includes(suffix));
    assert.doesNotMatch(hidden.html, /The Hall|High Street|\{\{/);
    assert.match(hidden.html, /Hidden in the demo/);

    const tested = await ok(
      await call("POST", `${messageUrl}/test`, admin.cookie),
    );
    assert.deepEqual(tested.sentTo, [admin.email]);
    const testMail = transport.sent().at(-1);
    assert.equal(testMail?.to, admin.email);
    assert.equal(testMail?.subject, "[Test] Doors at six, c-admin");
    assert.deepEqual(testMail?.headers, {});

    // A field's value can be long (a description) or run over lines
    // (directions): the subject and preview text stay one line, capped as
    // an account email's are. A misspelt field in either holds the send.
    const inAMonth = new Date(clock + 30 * 24 * hour);
    const talks = await ok(
      await call("POST", "/api/admin/community/events", admin.cookie, {
        audience: "anyone",
        slug: `c2-long-${suffix}`,
        title: `Talks ${suffix}`,
        description: "Talk ".repeat(200).trim(),
        startsAt: inAMonth.toISOString(),
        endsAt: new Date(inAMonth.getTime() + hour).toISOString(),
        timeZone: "Europe/London",
        place: "in_person",
        venueName: "The Annex",
        address: "2 High Street, London",
        directions: "Turn left at the gate.\nThe room is upstairs.",
        capacity: 20,
      }),
      201,
    );
    eventIds.push(talks.id);
    const talksUrl = `/api/admin/events/${talks.id}/messages`;
    const talksDraft = await ok(await call("POST", talksUrl, admin.cookie));
    const talksMessage = `${talksUrl}/${talksDraft.id}`;
    const misspelt = await ok(
      await call("PUT", talksMessage, admin.cookie, {
        baseUpdatedAt: talksDraft.updatedAt,
        subject: "Reminder: {{event.titel}}",
        preheader: "{{event.start_time}}",
      }),
    );
    const heldSend = await call("POST", `${talksMessage}/send`, admin.cookie, {
      baseUpdatedAt: misspelt.updatedAt,
    });
    assert.equal(heldSend.status, 400);
    assert.match(
      (await heldSend.json()).error.message,
      /^The subject: \{\{event\.titel\}\} isn't one of an event's fields, so it would arrive blank\. Did you mean \{\{event\.title\}\}\?/,
    );
    const long = await ok(
      await call("PUT", talksMessage, admin.cookie, {
        baseUpdatedAt: misspelt.updatedAt,
        subject: "{{event.directions}} {{event.description}}",
        preheader: "{{event.directions}}{{event.start_time}}",
      }),
    );
    const misspeltPreheader = await call(
      "POST",
      `${talksMessage}/send`,
      admin.cookie,
      { baseUpdatedAt: long.updatedAt },
    );
    assert.equal(misspeltPreheader.status, 400);
    assert.match(
      (await misspeltPreheader.json()).error.message,
      /^The preview text: \{\{event\.start_time\}\} isn't one of an event's fields/,
    );
    await ok(await call("POST", `${talksMessage}/test`, admin.cookie));
    const longMail = transport.sent().at(-1);
    const words = `Turn left at the gate. The room is upstairs. ${"Talk ".repeat(200).trim()}`;
    assert.equal(longMail?.subject, `[Test] ${words.slice(0, 300)}`);
    assert.ok(
      longMail?.html.includes("Turn left at the gate. The room is upstairs."),
    );
    assert.ok(!longMail?.html.includes("{{"));

    // Bo's address is suppressed and Cy stopped this event's messages.
    await db.insert(schema.newsletterSuppressions).values({
      email: bo,
      reason: "bounced",
    });
    const cyToken = eventStopToken(secret, event.id, cy.toUpperCase());
    assert.deepEqual(readEventStopToken(secret, cyToken), {
      eventId: event.id,
      email: cy,
    });
    assert.equal(readEventStopToken(secret, `${cyToken}x`), null);
    assert.equal(
      (
        await call("POST", "/api/event-messages/stop", undefined, {
          token: `${cyToken}x`,
        })
      ).status,
      404,
    );
    assert.deepEqual(
      await ok(
        await call("POST", "/api/event-messages/stop", undefined, {
          token: cyToken,
        }),
      ),
      { email: cy, event: event.title },
    );
    const after = await ok(await reach({ tierIds: [], in: null }));
    assert.deepEqual([after.people, after.left], [1, 2]);

    // Sending: only from the copy the admin saw, once.
    assert.equal(
      (
        await call("POST", `${messageUrl}/send`, admin.cookie, {
          baseUpdatedAt: draft.updatedAt,
        })
      ).status,
      409,
    );
    const sending = await ok(
      await call("POST", `${messageUrl}/send`, admin.cookie, {
        baseUpdatedAt: edited.updatedAt,
      }),
    );
    assert.equal(sending.status, "sending");
    assert.equal(sending.recipients, 3);
    assert.equal(sending.skipped, 2);
    assert.equal(sending.sentBy, admin.name);
    assert.equal(
      (
        await call("POST", `${messageUrl}/send`, admin.cookie, {
          baseUpdatedAt: sending.updatedAt,
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await call("PUT", messageUrl, admin.cookie, {
          baseUpdatedAt: sending.updatedAt,
          subject: "Changed",
        })
      ).status,
      409,
    );
    assert.equal((await call("DELETE", messageUrl, admin.cookie)).status, 409);

    const before = transport.sent().length;
    assert.deepEqual(await events.messages.deliver(), { sent: 1, failed: 0 });
    const went = transport.sent().slice(before);
    assert.deepEqual(
      went.map((message) => [message.to, message.subject]),
      [[ann.email, "Doors at six, Ann"]],
    );
    assert.equal(went[0]?.stream, "newsletter");
    assert.match(
      went[0]?.headers["List-Unsubscribe"] ?? "",
      /\/api\/event-messages\/stop\/one-click\?token=/,
    );
    assert.match(went[0]?.html ?? "", /\/email\/events\?token=/);
    assert.match(went[0]?.html ?? "", /Bring your ticket to The Hall/);
    // Nothing more to send: it's sent, with who it went to.
    assert.deepEqual(await events.messages.deliver(), { sent: 0, failed: 0 });
    const done = await ok(await call("GET", messageUrl, admin.cookie));
    assert.deepEqual(
      [done.status, done.sent, done.skipped, done.failed],
      ["sent", 1, 2, 0],
    );
    const listed = await ok(await call("GET", messagesUrl, admin.cookie));
    assert.equal(listed.messages.length, 1);
    assert.equal(listed.messages[0].design, undefined);

    // One click from Ann's mail app stops hers.
    const oneClick = new URL(
      (went[0]?.headers["List-Unsubscribe"] ?? "").slice(1, -1),
    );
    assert.deepEqual(
      await ok(
        await app.request(`${oneClick.pathname}${oneClick.search}`, {
          method: "POST",
          headers: {
            "content-type": "application/x-www-form-urlencoded",
            [CLIENT_IP_HEADER]: testIp(),
          },
          body: "List-Unsubscribe=One-Click",
        }),
      ),
      { ok: true },
    );
    const nobody = await ok(await reach({ tierIds: [], in: null }));
    assert.deepEqual([nobody.people, nobody.left], [0, 3]);
    const second = await ok(await call("POST", messagesUrl, admin.cookie));
    assert.equal(
      (
        await call("POST", `${messagesUrl}/${second.id}/send`, admin.cookie, {
          baseUpdatedAt: second.updatedAt,
        })
      ).status,
      409,
    );
    assert.equal(
      (await call("DELETE", `${messagesUrl}/${second.id}`, admin.cookie))
        .status,
      200,
    );

    /* Reminders and a new time, once per address ------------------------- */

    await communityEvents.remind();
    await communityEvents.remind();
    await events.tick();
    const reminded = [ann.email, bo, cy].map((email) =>
      accountMailTo(email).map((message) => [message.kind, message.subject]),
    );
    const day = `Reminder: ${event.title}`;
    for (const each of reminded) {
      assert.equal(each.length, 1, JSON.stringify(reminded));
      assert.equal(each[0]?.[0], "ticket");
      assert.ok(String(each[0]?.[1]).startsWith(day), String(each[0]?.[1]));
    }
    await events.tick();
    assert.equal(accountMailTo(ann.email).length, 1);

    // A new time: each holder hears once.
    const movedTo = new Date(startsAt.getTime() + hour);
    await ok(
      await call(
        "PATCH",
        `/api/admin/community/events/${event.id}`,
        admin.cookie,
        {
          startsAt: movedTo.toISOString(),
          endsAt: new Date(movedTo.getTime() + 3 * hour).toISOString(),
        },
      ),
    );
    await events.tick();
    for (const email of [ann.email, bo, cy])
      assert.deepEqual(
        accountMailTo(email)
          .slice(1)
          .map((message) => message.subject),
        [`New time for ${event.title}`],
      );

    // An hour before.
    later(movedTo.getTime() - clock - 30 * minute);
    await communityEvents.remind();
    await events.tick();
    assert.equal(
      accountMailTo(bo).at(-1)?.subject,
      `Starting soon: ${event.title}`,
    );

    /* "Checks in" and "Attends an event", at the door -------------------- */

    later(31 * minute);
    const boTicket = ticketOf(bo);
    await ok(
      await call("POST", `/api/door/${event.id}/scans`, admin.cookie, {
        scans: [
          {
            key: `scan-bo-${suffix}`,
            ticketId: boTicket.id,
            kind: "admit",
            at: now().toISOString(),
          },
        ],
      }),
    );
    later(minute);
    await flows.tick();
    // Bo has no account, but being let in confirms them.
    assert.deepEqual(await runsOf(checkedIn.id), [bo]);
    assert.deepEqual(await runsOf(attended.id), [bo]);

    /* After it: thanks, sorry we missed you, and "How was it?" ----------- */

    // Its design holds the event's fields (PRD 155, part E): each email
    // is filled from the event it's about.
    const edits = createEmailTemplates(db, mailEnv).current;
    setTemplateEdits(async (kind) =>
      kind === "eventFollowUp"
        ? {
            subject: "{{subject}}",
            preview: "",
            content: {
              type: "doc",
              content: [
                {
                  type: "paragraph",
                  content: [{ type: "text", text: "{{body}}" }],
                },
                {
                  type: "paragraph",
                  content: [
                    {
                      type: "text",
                      text: "Until next time at {{event.venue}}{{event.nope}}.",
                    },
                  ],
                },
              ],
            },
          }
        : edits(kind),
    );
    later(3 * hour + 2 * hour + 5 * minute);
    await events.tick();
    setTemplateEdits(edits);
    await flows.tick();
    // The event scanned people in, so its end starts nobody more.
    assert.deepEqual(await runsOf(attended.id), [bo]);
    const thanks = (email: string) => {
      const found = accountMailTo(email).filter(
        (message) => message.kind === "eventFollowUp",
      );
      assert.equal(found.length, 1, email);
      return found[0] as Json;
    };
    const boThanks = thanks(bo);
    assert.equal(boThanks.subject, `Thanks for coming to ${event.title}`);
    assert.equal(boThanks.title, "See the event");
    const choices = boThanks.blocks.find(
      (block: Json) => block.type === "choices",
    );
    assert.deepEqual(
      choices.options.map((option: Json) => option.label),
      ["1", "2", "3", "4", "5"],
    );
    const annThanks = thanks(ann.email);
    assert.equal(annThanks.subject, `Sorry we missed you at ${event.title}`);
    assert.ok(
      !annThanks.blocks.some((block: Json) => block.type === "choices"),
    );
    thanks(cy);
    // Drawn as an account email, with its scores as links.
    const drawn = account.transport
      .sent()
      .find(
        (message) =>
          message.to === bo && /Thanks for coming/.test(message.subject),
      );
    assert.ok(drawn);
    assert.match(drawn.html, /\/feedback\/[^"?]+\?score=5/);
    assert.match(drawn.html, /Until next time at The Hall\./);
    assert.doesNotMatch(drawn.html, /\{\{/);
    await events.tick();
    assert.equal(
      accountMailTo(bo).filter((message) => message.kind === "eventFollowUp")
        .length,
      1,
    );

    // The answer: a score from the email's link, then a comment.
    const href = new URL(choices.options[3].href);
    assert.equal(href.searchParams.get("score"), "4");
    const token = decodeURIComponent(href.pathname.split("/").at(-1) ?? "");
    assert.deepEqual(readFeedbackToken(secret, token), {
      eventId: event.id,
      email: bo,
    });
    assert.equal(token, feedbackToken(secret, event.id, bo));
    const feedbackUrl = `/api/event-feedback/${encodeURIComponent(token)}`;
    assert.equal(
      (
        await call(
          "GET",
          `/api/event-feedback/${encodeURIComponent(`${token}x`)}`,
        )
      ).status,
      404,
    );
    const link = await ok(await call("GET", feedbackUrl));
    assert.equal(link.event.title, event.title);
    assert.equal(link.event.href, `/events/${slug}`);
    assert.equal(link.score, null);
    assert.equal(
      (await ok(await call("PUT", feedbackUrl, undefined, { score: 4 }))).score,
      4,
    );
    assert.equal(
      (await call("PUT", feedbackUrl, undefined, { score: 6 })).status,
      400,
    );
    await ok(
      await call("PUT", feedbackUrl, undefined, {
        score: 5,
        comment: "  Great talks, more please  ",
      }),
    );
    // A score again, from the email, keeps the comment.
    const again = await ok(
      await call("PUT", feedbackUrl, undefined, { score: 3 }),
    );
    assert.deepEqual(
      [again.score, again.comment],
      [3, "Great talks, more please"],
    );
    // The demo signed in answers as the link's holder too.
    assert.equal((await call("GET", feedbackUrl, viewer.cookie)).status, 200);

    const summaryUrl = `/api/admin/events/${event.id}/feedback`;
    const summary = await ok(await call("GET", summaryUrl, admin.cookie));
    assert.deepEqual(
      [summary.count, summary.average, summary.scores],
      [1, 3, [0, 0, 1, 0, 0]],
    );
    assert.deepEqual(
      summary.answers.map((answer: Json) => [answer.name, answer.comment]),
      [["Bo Baker", "Great talks, more please"]],
    );
    const maskedSummary = await ok(
      await call("GET", summaryUrl, viewer.cookie),
    );
    assert.equal(maskedSummary.average, 3);
    assert.ok(!JSON.stringify(maskedSummary).includes("Great talks"));
    assert.ok(!JSON.stringify(maskedSummary).includes("Baker"));
    assert.equal((await call("GET", summaryUrl, member.cookie)).status, 403);

    // With the attendees, beside their ticket.
    const attendeesUrl = `/api/admin/community/events/${event.id}/attendees`;
    const boRow = (
      await ok(await call("GET", attendeesUrl, admin.cookie))
    ).attendees.find((row: Json) => row.email === bo);
    assert.deepEqual(boRow.feedback, {
      score: 3,
      comment: "Great talks, more please",
    });
    const boMasked = (
      await ok(await call("GET", attendeesUrl, viewer.cookie))
    ).attendees.find((row: Json) => row.ticket?.id === boTicket.id);
    assert.equal(boMasked.feedback.score, 3);
    assert.notEqual(boMasked.feedback.comment, "Great talks, more please");
  } finally {
    await resetFlows();
    if (settingsBefore)
      await db
        .update(schema.newsletterSettings)
        .set(settingsBefore)
        .where(eq(schema.newsletterSettings.id, "newsletter"));
    else
      await db
        .delete(schema.newsletterSettings)
        .where(eq(schema.newsletterSettings.id, "newsletter"));
    if (eventIds.length)
      await db
        .delete(schema.communityEvents)
        .where(inArray(schema.communityEvents.id, eventIds));
    if (emails.length)
      await db
        .delete(schema.newsletterSuppressions)
        .where(inArray(schema.newsletterSuppressions.email, emails));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
