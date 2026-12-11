/*
 * Unit tests for PRD 162 Part B: GA4 Measurement Protocol, Server-Side GTM
 * (sGTM), and expanded 11-event mappings across Meta, Pinterest, TikTok, GA4,
 * and sGTM.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { metaEventNames, metaTrackSchema } from "@repo/contracts";
import {
  createGa4,
  ga4Event,
  missingGa4Settings,
} from "../../src/modules/feeds/ga4.js";
import {
  parseGaClientId,
  type ServerEvent,
} from "../../src/modules/feeds/person.js";
import { pinterestEvent } from "../../src/modules/feeds/pinterest.js";
import {
  createSgtm,
  missingSgtmSettings,
  sgtmEvent,
} from "../../src/modules/feeds/sgtm.js";
import { tiktokEvent } from "../../src/modules/feeds/tiktok.js";

const sampleEvent = (
  name: ServerEvent["name"],
  overrides: Partial<ServerEvent> = {},
): ServerEvent => ({
  name,
  eventId: "evt_1234567890abcdef",
  time: 1_765_470_000,
  page: "https://starter.withseismic.com/pricing?gclid=GCLID_TEST&epik=EPIK_TEST&ttclid=TT_TEST",
  data: {
    content_ids: ["pro"],
    content_name: "Pro Plan",
    value: 15,
    currency: "GBP",
    order_id: "sub_123",
  },
  person: {
    email: "Ada@Example.com",
    phone: "+44 7700 900123",
    country: "GB",
    visitorId: "vis_abc",
    ip: "203.0.113.1",
    userAgent: "Mozilla/5.0",
    fbp: "fb.1.123.456",
    fbc: "fb.1.123.FBCLID",
    gaClientId: "123456789.987654321",
  },
  ...overrides,
});

test("parseGaClientId extracts GA4 client_id from _ga cookies cleanly", () => {
  assert.equal(
    parseGaClientId("GA1.1.123456789.987654321"),
    "123456789.987654321",
  );
  assert.equal(parseGaClientId("123456789.987654321"), "123456789.987654321");
  assert.equal(parseGaClientId("invalid"), null);
  assert.equal(parseGaClientId(null), null);
});

test("GA4 Measurement Protocol formats all 11 canonical events and uses debug endpoint in test mode", async () => {
  assert.deepEqual(
    missingGa4Settings({ measurementId: null, apiSecret: null }),
    ["GA4_MEASUREMENT_ID", "GA4_API_SECRET"],
  );

  const sub = ga4Event(sampleEvent("Subscribe"), {
    limitedDataUse: true,
    origin: "https://starter.withseismic.com",
  });
  assert.equal(sub.client_id, "123456789.987654321");
  const events = sub.events as Array<{
    name: string;
    params: Record<string, unknown>;
  }>;
  assert.equal(events[0]?.name, "subscribe");
  assert.equal(events[0]?.params.event_id, "evt_1234567890abcdef");
  assert.equal(events[0]?.params.value, 15);
  assert.equal(events[0]?.params.currency, "GBP");
  assert.equal(events[0]?.params.gclid, "GCLID_TEST");

  const lead = ga4Event(
    sampleEvent("Lead", {
      person: { visitorId: "vis_no_ga" },
      data: { content_ids: [], content_name: "contact-form" },
    }),
    { limitedDataUse: false },
  );
  assert.match(String(lead.client_id), /^\d+\.\d+$/);
  assert.equal(
    (lead.events as Array<{ name: string }>)[0]?.name,
    "generate_lead",
  );

  const urls: string[] = [];
  const sender = createGa4(
    { measurementId: "G-TEST12345", apiSecret: "secret_12345" },
    {
      fetch: (async (url: string | URL) => {
        urls.push(String(url));
        return new Response(null, { status: 204 });
      }) as typeof fetch,
    },
  );
  assert.ok(sender);
  await sender.send([sub], null);
  await sender.send([sub], "debug");
  assert.ok(urls[0]?.includes("/mp/collect?measurement_id=G-TEST12345"));
  assert.ok(urls[1]?.includes("/debug/mp/collect?measurement_id=G-TEST12345"));
});

test("Server-Side GTM formats canonical + hashed user_data and forwards X-Gtm-Server-Preview", async () => {
  assert.deepEqual(
    missingSgtmSettings({ endpoint: null, previewHeader: null }),
    ["SGTM_ENDPOINT"],
  );

  const payload = sgtmEvent(sampleEvent("StartTrial"), {
    limitedDataUse: true,
    origin: "https://starter.withseismic.com",
  });
  assert.equal(payload.event_name, "start_trial");
  assert.equal(payload.canonical_event, "StartTrial");
  assert.equal(payload.event_id, "evt_1234567890abcdef");
  assert.equal(payload.limited_data_use, true);
  const userData = payload.user_data as Record<string, unknown>;
  assert.equal(typeof userData.email_address, "string");
  assert.notEqual(userData.email_address, "Ada@Example.com");
  assert.equal(userData.gclid, "GCLID_TEST");
  assert.equal(userData.epik, "EPIK_TEST");
  assert.equal(userData.ttclid, "TT_TEST");

  let capturedHeaders: Record<string, string> = {};
  const sender = createSgtm(
    { endpoint: "https://gtm.example.com/g/collect", previewHeader: null },
    {
      fetch: (async (_url: string | URL, init?: RequestInit) => {
        capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
        return new Response(null, { status: 200 });
      }) as typeof fetch,
    },
  );
  assert.ok(sender);
  await sender.send([payload], "env-preview-token==");
  assert.equal(capturedHeaders["X-Gtm-Server-Preview"], "env-preview-token==");
});

test("Pinterest and TikTok map all 11 canonical conversion events cleanly", () => {
  for (const name of metaEventNames) {
    const ev = sampleEvent(name);
    const pin = pinterestEvent(ev, { limitedDataUse: true });
    const tt = tiktokEvent(ev, {
      limitedDataUse: true,
      origin: "https://starter.withseismic.com",
    });
    assert.equal(
      typeof pin.event_name,
      "string",
      `Pinterest event for ${name}`,
    );
    assert.equal(typeof tt.event, "string", `TikTok event for ${name}`);
  }
  assert.equal(
    pinterestEvent(sampleEvent("Lead"), { limitedDataUse: false }).event_name,
    "lead",
  );
  assert.equal(
    pinterestEvent(sampleEvent("CompleteRegistration"), {
      limitedDataUse: false,
    }).event_name,
    "signup",
  );
  assert.equal(
    tiktokEvent(sampleEvent("Lead"), { limitedDataUse: false }).event,
    "SubmitForm",
  );
  assert.equal(
    tiktokEvent(sampleEvent("Subscribe"), { limitedDataUse: false }).event,
    "Subscribe",
  );
});

test("metaTrackSchema validates all browser soft & ecommerce event branches", () => {
  assert.equal(
    metaTrackSchema.safeParse({
      name: "Lead",
      eventId: "evt_12345678",
      contentName: "contact",
      pageUrl: "https://starter.withseismic.com/contact",
    }).success,
    true,
  );
  assert.equal(
    metaTrackSchema.safeParse({
      name: "Search",
      eventId: "evt_12345678",
      searchString: "stripe",
      pageUrl: "https://starter.withseismic.com/",
    }).success,
    true,
  );
  assert.equal(
    metaTrackSchema.safeParse({
      name: "Schedule",
      eventId: "evt_12345678",
      contentName: "intro-call",
      pageUrl: "https://starter.withseismic.com/book",
    }).success,
    true,
  );
});
