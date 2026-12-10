import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { appEvents as catalogue, webhookEventIds } from "@repo/contracts";
import { and, createDatabase, eq, inArray, or, schema, sql } from "@repo/db";
import type { BillingTransaction } from "../../src/modules/billing/hooks.js";
import { withFileLinks } from "../../src/modules/forms/files.js";
import { createAppEvents } from "../../src/modules/hooks/service.js";
import { createWebhooks } from "../../src/modules/webhooks/service.js";

// What a receiver gets, byte for byte: each event's body, headers and
// signature, pinned in tests/fixtures/webhook-wire.json from the code as it
// was before webhooks read the event outbox (PRD 105, part B2), and sent
// now from the outbox. Only the event's id changes from run to run, so
// it's replaced before comparing.
// UPDATE_WEBHOOK_WIRE=1 writes the fixture again; don't, unless the wire
// format is meant to change (it isn't: receivers depend on it).

const fixturePath = new URL("../fixtures/webhook-wire.json", import.meta.url);
const secret = "whsec_wire_fixture_0123456789abcdefghijklmn";
const clock = new Date("2026-11-20T10:00:00.000Z");
const endpointId = "we_wire_fixture";
const organizationId = "org_wire_fixture";
const submissionId = "sub_wire_fixture";
// License keys' events (PRD 150, part B), sent as their samples are.
const licenseEvents = [
  ["license.activated", "license.activated:wire_fixture"],
  ["license.deactivated", "license.deactivated:wire_fixture"],
  ["license.revoked", "license.revoked:wire_fixture"],
  ["license.reinstated", "license.reinstated:wire_fixture"],
] as const;
const keys = [
  `payment.first:${organizationId}`,
  `form.submitted:${submissionId}`,
  ...licenseEvents.map(([, key]) => key),
];
const linkSecret = "test-secret-with-at-least-thirty-two-characters";

type Wire = Record<
  string,
  { headers: Record<string, string>; body: string; signature: string }
>;

const user = {
  id: "user_wire",
  email: "ada@example.com",
  name: "Ada Lovelace",
  emailVerified: false,
  createdAt: new Date("2026-11-20T09:59:00.000Z"),
};
const experiment = {
  id: "exp_wire",
  name: "Hero words",
  kind: "page",
  pageId: "page_wire",
  pageSlug: "pricing",
  pageTitle: "Pricing",
  visitors: 1234,
  conversions: 56,
  startedAt: "2026-11-01T00:00:00.000Z",
  endedAt: "2026-11-20T09:00:00.000Z",
  winnerVariantId: "var_b",
  variants: [
    { id: "var_a", key: "a", name: "Original" },
    { id: "var_b", key: "b", name: "Bolder" },
  ],
};
const enquiry = {
  id: "enq_wire",
  name: "Grace Hopper",
  email: "grace@example.com",
  company: null,
  website: "https://example.com",
  topic: "Sales",
  message: 'Hello — ünïcode ✓ "quotes" and a\nnew line',
  page: "/contact",
  createdAt: new Date("2026-11-20T09:58:00.000Z"),
};
const affiliate = {
  id: "aff_wire",
  userId: "user_wire",
  name: "Ada Lovelace",
  email: "ada@example.com",
  code: "ADA10",
  groupId: null,
  approvedAt: new Date("2026-11-20T09:57:00.000Z"),
};
const submitted = {
  form: { id: "form_wire", name: "Contact", slug: "contact" },
  submission: {
    id: submissionId,
    answers: { name: "Ada", cv: ["ffl_wire"], plan: "pro" },
    fields: [
      { key: "name", label: "Name", type: "text", value: "Ada" },
      {
        key: "cv",
        label: "CV",
        type: "file",
        value: "cv.pdf",
        files: [{ id: "ffl_wire", name: "cv.pdf", url: null }],
      },
      { key: "plan", label: "Plan", type: "select", value: "pro" },
    ],
    context: { page: "/contact", utm: { source: "news", medium: "email" } },
    createdAt: new Date("2026-11-20T09:56:00.000Z"),
  },
};
const paid = {
  eventId: "evt_stripe_wire",
  invoiceId: "in_wire",
  organizationId,
  stripeCustomerId: "cus_wire",
  subscriptionId: "sub_stripe_wire",
  plan: "pro",
  amountPaid: 2900,
  tax: 0,
  currency: "usd",
  billingReason: "subscription_create",
  paidAt: new Date("2026-11-20T09:55:00.000Z"),
};

const sign = (timestamp: string, body: string) =>
  createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");

test("a receiver gets the same bytes, headers and signature for every event as before", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const { db, pool } = createDatabase(process.env.TEST_DATABASE_URL as string);
  const received: { headers: IncomingHttpHeaders; body: string }[] = [];
  const receiver = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      received.push({
        headers: request.headers,
        body: Buffer.concat(chunks).toString("utf8"),
      });
      response.writeHead(200).end("ok");
    });
  });
  await new Promise<void>((resolve) => receiver.listen(0, resolve));
  const port = (receiver.address() as AddressInfo).port;
  const webhooks = createWebhooks(db, {
    allowLocal: true,
    now: () => clock,
    manualCooldownMs: 0,
    beforeSend: (payload) =>
      withFileLinks(payload, {
        secret: linkSecret,
        origin: "https://app.example.com",
        now: () => clock,
      }),
  });
  // The events are raised as the app raises them, into the outbox, which
  // webhooks read; nothing runs in the background, so this test sends.
  const appEvents = createAppEvents(db, { now: () => clock, worker: false });
  appEvents.addConsumer(webhooks.outbox);
  const forget = async () => {
    await db
      .delete(schema.webhookEndpoints)
      .where(eq(schema.webhookEndpoints.id, endpointId));
    await db
      .delete(schema.webhookEvents)
      .where(inArray(schema.webhookEvents.key, keys));
    await db
      .delete(schema.appEvents)
      .where(
        or(
          inArray(schema.appEvents.key, keys),
          and(
            eq(schema.appEvents.name, "invoice.paid"),
            sql`${schema.appEvents.payload} -> 'invoice' ->> 'id' = ${paid.invoiceId}`,
          ),
        ),
      );
  };
  const ids: string[] = [];

  try {
    await forget();
    await db
      .insert(schema.organization)
      .values({ id: organizationId, name: "Wire Co", slug: "wire-co-fixture" })
      .onConflictDoNothing();
    await db.insert(schema.webhookEndpoints).values({
      id: endpointId,
      url: `http://127.0.0.1:${port}/hook`,
      description: "Wire fixture",
      events: [...webhookEventIds],
      formIds: [],
      secret,
      createdAt: clock,
      updatedAt: clock,
    });

    // Each event, from where it happens, into the outbox.
    await appEvents.userSignedUp(user);
    await appEvents.experimentFinished(experiment);
    await appEvents.enquiryReceived(enquiry);
    await appEvents.affiliateApproved(affiliate);
    await appEvents.formSubmitted(submitted);
    await db.transaction(async (tx) => {
      for (const listener of appEvents.hooks.invoicePaid)
        await listener(paid, tx as unknown as BillingTransaction, {
          afterCommit: () => {},
        });
    });
    for (const [name, key] of licenseEvents)
      await db.transaction((tx) =>
        appEvents.license(
          tx as unknown as BillingTransaction,
          name,
          catalogue[name].sample,
          { key },
        ),
      );
    await webhooks.deliver();
    // And the two sent from Admin → Integrations, in the request.
    await webhooks.test(endpointId);
    await webhooks.sampleForm(endpointId, submitted);

    assert.equal(received.length, webhookEventIds.length + 2);
    const wire: Wire = {};
    for (const { headers, body } of received) {
      const id = String(headers["x-webhook-id"]);
      ids.push(id);
      const type = String(headers["x-webhook-event"]);
      const name =
        JSON.parse(body).data.test === true ? `${type} (sample)` : type;
      // The signature is the endpoint's secret over "<t>.<body>", t now.
      const signature = String(headers["x-webhook-signature"]);
      const [, timestamp, digest] =
        /^t=(\d+),v1=([0-9a-f]{64})$/.exec(signature) ?? [];
      assert.equal(timestamp, String(clock.getTime() / 1000), name);
      assert.equal(digest, sign(timestamp as string, body), name);
      assert.match(id, /^evt_[0-9a-f]{32}$/);
      const same = body.replaceAll(id, "evt_FIXTURE");
      wire[name] = {
        headers: Object.fromEntries(
          [
            "content-type",
            "content-length",
            "user-agent",
            "x-webhook-id",
            "x-webhook-event",
            "x-form-submission-id",
          ]
            .filter((header) => headers[header] !== undefined)
            .map((header) => [
              header,
              String(headers[header]).replaceAll(id, "evt_FIXTURE"),
            ]),
        ),
        body: same,
        signature: `t=${timestamp},v1=${sign(timestamp as string, same)}`,
      };
    }
    if (process.env.UPDATE_WEBHOOK_WIRE === "1")
      writeFileSync(fixturePath, `${JSON.stringify(wire, null, 2)}\n`);
    // A missing fixture fails: it's the record of what receivers got.
    assert.ok(
      existsSync(fixturePath),
      `${fixturePath} is missing; it pins what receivers get, so restore it from git`,
    );
    const pinned = JSON.parse(readFileSync(fixturePath, "utf8")) as Wire;
    assert.deepEqual(Object.keys(wire).sort(), Object.keys(pinned).sort());
    for (const name of Object.keys(pinned))
      assert.deepEqual(wire[name], pinned[name], name);
  } finally {
    await forget();
    if (ids.length) {
      await db
        .delete(schema.webhookEvents)
        .where(inArray(schema.webhookEvents.id, ids));
      // An outbox event's webhook id is its own, as evt_.
      await db.delete(schema.appEvents).where(
        inArray(
          schema.appEvents.id,
          ids.map((id) => id.replace(/^evt_/, "aev_")),
        ),
      );
    }
    await db
      .delete(schema.organization)
      .where(eq(schema.organization.id, organizationId));
    await new Promise((resolve) => receiver.close(resolve));
    await pool.end();
  }
});
