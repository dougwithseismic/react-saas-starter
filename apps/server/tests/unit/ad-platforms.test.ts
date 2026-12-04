import assert from "node:assert/strict";
import { createHash, createVerify, generateKeyPairSync } from "node:crypto";
import test from "node:test";
import type { FeedRow } from "@repo/contracts";
import { metaEvent } from "../../src/modules/feeds/events.js";
import {
  createMerchant,
  type MerchantConfig,
  merchantErrorKind,
  missingMerchantSettings,
  priceOf,
  productInputOf,
  readServiceAccount,
} from "../../src/modules/feeds/google.js";
import type { ServerEvent } from "../../src/modules/feeds/person.js";
import {
  createPinterest,
  missingPinterestSettings,
  pinterestErrorKind,
  pinterestEvent,
} from "../../src/modules/feeds/pinterest.js";
import { kindOf, PlatformError } from "../../src/modules/feeds/queue.js";
import {
  createTiktok,
  missingTiktokSettings,
  tiktokErrorKind,
  tiktokEvent,
} from "../../src/modules/feeds/tiktok.js";

// Pinterest's, TikTok's and Google's adapters (PRD 103, part C2) with a
// fake fetch: each platform's payload from one event, the ids the feed
// uses, consent's restricted processing, what each kind of no means, and
// Google's service account sign-in. Nothing here reaches a platform.

const sha = (text: string) => createHash("sha256").update(text).digest("hex");

const purchase: ServerEvent = {
  name: "Purchase",
  eventId: "purchase:cs_test_1",
  time: 1_796_385_600,
  page: "https://shop.example.com/store/product/tee",
  data: {
    content_ids: ["TEE-RED-M", "MUG-01"],
    content_type: "product",
    contents: [
      { id: "TEE-RED-M", quantity: 1, item_price: 24 },
      { id: "MUG-01", quantity: 2, item_price: 15 },
    ],
    value: 54,
    currency: "GBP",
    num_items: 3,
    order_id: "1042",
  },
  person: {
    email: " Buyer@Example.com ",
    phone: "+44 7700 900123",
    country: "GB",
    visitorId: "visitor-1",
    ip: "203.0.113.7",
    userAgent: "Mozilla/5.0 (Macintosh) Safari/605.1.15",
    fbp: "fb.1.1.42",
    fbc: null,
    epik: "dj0yJnU9epik",
    ttclid: "E.C.P.ttclid",
  },
};

type Call = { url: string; init: RequestInit };
/** A fetch that records each call and answers from the list, in order. */
function fakeFetch(answers: (Response | Error)[]) {
  const calls: Call[] = [];
  const request = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    const answer = answers.shift();
    if (!answer) throw new Error("No answer left");
    if (answer instanceof Error) throw answer;
    return answer;
  }) as typeof fetch;
  return { calls, fetch: request };
}
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
const bodyOf = (call: Call | undefined) =>
  JSON.parse(String(call?.init.body ?? "null"));
const headersOf = (call: Call | undefined) =>
  (call?.init.headers ?? {}) as Record<string, string>;

test("one event, as Meta, Pinterest and TikTok each take it", () => {
  const meta = metaEvent(purchase, { limitedDataUse: false });
  const pinterest = pinterestEvent(purchase, { limitedDataUse: false });
  const tiktok = tiktokEvent(purchase, { limitedDataUse: false });
  // One id everywhere, so each platform counts the pixel's copy once.
  assert.equal(meta.event_id, "purchase:cs_test_1");
  assert.equal(pinterest.event_id, "purchase:cs_test_1");
  assert.equal(tiktok.event_id, "purchase:cs_test_1");

  // Pinterest: its own names, hashed arrays, money as text, the click id.
  assert.deepEqual(pinterest, {
    event_name: "checkout",
    action_source: "web",
    event_time: 1_796_385_600,
    event_id: "purchase:cs_test_1",
    event_source_url: "https://shop.example.com/store/product/tee",
    opt_out: false,
    user_data: {
      em: [sha("buyer@example.com")],
      ph: [sha("447700900123")],
      country: [sha("gb")],
      external_id: [sha("visitor-1")],
      client_ip_address: "203.0.113.7",
      client_user_agent: "Mozilla/5.0 (Macintosh) Safari/605.1.15",
      click_id: "dj0yJnU9epik",
    },
    custom_data: {
      currency: "GBP",
      value: "54",
      content_ids: ["TEE-RED-M", "MUG-01"],
      contents: [
        { id: "TEE-RED-M", quantity: 1, item_price: "24" },
        { id: "MUG-01", quantity: 2, item_price: "15" },
      ],
      num_items: 3,
      order_id: "1042",
    },
  });
  // Every event Meta's pixel sends has a Pinterest name.
  for (const [name, expected] of [
    ["ViewContent", "page_visit"],
    ["AddToCart", "add_to_cart"],
    ["InitiateCheckout", "initiate_checkout"],
  ] as const)
    assert.equal(
      pinterestEvent({ ...purchase, name }, { limitedDataUse: false })
        .event_name,
      expected,
    );

  // TikTok: E.164 phone hashed with its plus, ttclid plain, the catalogue's
  // ids with their type, and the page.
  assert.deepEqual(tiktok, {
    event: "Purchase",
    event_time: 1_796_385_600,
    event_id: "purchase:cs_test_1",
    user: {
      email: sha("buyer@example.com"),
      phone: sha("+447700900123"),
      external_id: sha("visitor-1"),
      ip: "203.0.113.7",
      user_agent: "Mozilla/5.0 (Macintosh) Safari/605.1.15",
      ttclid: "E.C.P.ttclid",
    },
    properties: {
      content_type: "product",
      content_ids: ["TEE-RED-M", "MUG-01"],
      contents: [
        { content_id: "TEE-RED-M", quantity: 1, price: 24 },
        { content_id: "MUG-01", quantity: 2, price: 15 },
      ],
      currency: "GBP",
      value: 54,
      num_items: 3,
      order_id: "1042",
    },
    page: { url: "https://shop.example.com/store/product/tee" },
    limited_data_use: false,
  });
  // A product page's group, by the feed's item_group_id.
  const group = tiktokEvent(
    {
      ...purchase,
      name: "ViewContent",
      data: { content_ids: ["prod_tee"], content_type: "product_group" },
    },
    { limitedDataUse: false },
  );
  assert.deepEqual(group.properties, {
    content_type: "product_group",
    content_ids: ["prod_tee"],
  });
  // TikTok needs a page for a web event: the site's own when it's unknown.
  assert.deepEqual(
    tiktokEvent(
      { ...purchase, page: null },
      { limitedDataUse: false, origin: "https://shop.example.com" },
    ).page,
    { url: "https://shop.example.com" },
  );
  assert.equal(
    "page" in
      tiktokEvent({ ...purchase, page: null }, { limitedDataUse: false }),
    false,
  );

  // No cookie yet: the click ids on the page's address, when they're
  // plain; the cookie wins when there is one.
  const landing = {
    ...purchase,
    page: "https://shop.example.com/store/product/tee?epik=dj0yJnU9page&ttclid=E.C.P.page",
    person: { ...purchase.person, epik: null, ttclid: null },
  };
  const userOf = (payload: Record<string, unknown>, key: string) =>
    (payload[key] as Record<string, unknown>) ?? {};
  assert.equal(
    userOf(pinterestEvent(landing, { limitedDataUse: false }), "user_data")
      .click_id,
    "dj0yJnU9page",
  );
  assert.equal(
    userOf(tiktokEvent(landing, { limitedDataUse: false }), "user").ttclid,
    "E.C.P.page",
  );
  assert.equal(
    userOf(pinterestEvent(purchase, { limitedDataUse: false }), "user_data")
      .click_id,
    "dj0yJnU9epik",
  );
  const odd = {
    ...landing,
    page: "https://shop.example.com/store/product/tee?epik=a%3Cb",
  };
  assert.equal(
    userOf(pinterestEvent(odd, { limitedDataUse: false }), "user_data")
      .click_id,
    undefined,
  );
});

test("restricted processing follows Meta's Limited Data Use on every platform", () => {
  const meta = metaEvent(purchase, { limitedDataUse: true });
  assert.deepEqual(meta.data_processing_options, ["LDU"]);
  const pinterest = pinterestEvent(purchase, { limitedDataUse: true });
  assert.equal(
    (pinterest.custom_data as Record<string, unknown>).opt_out_type,
    "ldp",
  );
  assert.equal(
    "opt_out_type" in
      (pinterestEvent(purchase, { limitedDataUse: false })
        .custom_data as Record<string, unknown>),
    false,
  );
  assert.equal(
    tiktokEvent(purchase, { limitedDataUse: true }).limited_data_use,
    true,
  );
});

test("a visitor the store knows little about: nothing made up", () => {
  const bare: ServerEvent = {
    ...purchase,
    name: "AddToCart",
    page: null,
    data: { content_ids: ["TEE-RED-M"], content_type: "product" },
    person: { ip: "203.0.113.7", userAgent: "Mozilla/5.0" },
  };
  const pinterest = pinterestEvent(bare, { limitedDataUse: false });
  assert.deepEqual(pinterest.user_data, {
    client_ip_address: "203.0.113.7",
    client_user_agent: "Mozilla/5.0",
  });
  assert.equal("event_source_url" in pinterest, false);
  assert.deepEqual(pinterest.custom_data, { content_ids: ["TEE-RED-M"] });
  const tiktok = tiktokEvent(bare, { limitedDataUse: false });
  assert.deepEqual(tiktok.user, {
    ip: "203.0.113.7",
    user_agent: "Mozilla/5.0",
  });
  // A phone too short to be one is left out.
  const short = pinterestEvent(
    { ...bare, person: { phone: "12345" } },
    { limitedDataUse: false },
  );
  assert.deepEqual(short.user_data, {});
});

test("what each platform's no means", () => {
  assert.equal(pinterestErrorKind(401), "auth");
  assert.equal(pinterestErrorKind(403), "auth");
  // "AdAccount not found": the id or the token's reach, not the event.
  assert.equal(pinterestErrorKind(404), "auth");
  assert.equal(pinterestErrorKind(429), "transient");
  assert.equal(pinterestErrorKind(503), "transient");
  assert.equal(pinterestErrorKind(400), "event");
  assert.equal(pinterestErrorKind(422), "event");
  assert.equal(pinterestErrorKind(409), "permanent");

  // TikTok's own code counts over its status.
  assert.equal(tiktokErrorKind(200, 40001), "auth");
  assert.equal(tiktokErrorKind(200, 40105), "auth");
  assert.equal(tiktokErrorKind(200, 40100), "transient");
  assert.equal(tiktokErrorKind(200, 40133), "transient");
  assert.equal(tiktokErrorKind(200, 50002), "transient");
  assert.equal(tiktokErrorKind(200, 40002), "event");
  assert.equal(tiktokErrorKind(401, null), "auth");
  assert.equal(tiktokErrorKind(0, null), "transient");
  assert.equal(tiktokErrorKind(418, null), "permanent");

  assert.equal(merchantErrorKind(401), "auth");
  assert.equal(merchantErrorKind(404), "auth");
  assert.equal(merchantErrorKind(429), "transient");
  assert.equal(merchantErrorKind(400), "event");

  assert.equal(kindOf(new PlatformError("no", 400, null, "event")), "event");
  assert.equal(kindOf(new Error("plain")), "transient");
});

test("each platform stays off until all of its keys are set", () => {
  assert.equal(
    createPinterest({ adAccountId: "549755885175", token: null }),
    null,
  );
  assert.deepEqual(
    missingPinterestSettings({ adAccountId: null, token: "t".repeat(30) }),
    ["PINTEREST_AD_ACCOUNT_ID"],
  );
  assert.equal(createTiktok({ pixelCode: null, token: "t".repeat(30) }), null);
  assert.deepEqual(missingTiktokSettings({ pixelCode: null, token: null }), [
    "TIKTOK_PIXEL_CODE",
    "TIKTOK_EVENTS_ACCESS_TOKEN",
  ]);
});

test("Pinterest: the token in a header, test mode, and each event's answer", async () => {
  const { calls, fetch } = fakeFetch([
    reply(200, {
      num_events_received: 2,
      num_events_processed: 1,
      events: [
        { status: "processed", error_message: null },
        { status: "failed", error_message: "Invalid event_time" },
      ],
    }),
    reply(200, { events: [{ status: "processed" }] }),
    reply(401, { code: 2, message: "Authentication failed." }),
  ]);
  const token = "pina_conversion-token-1234567890";
  const sender = createPinterest(
    { adAccountId: "549755885175", token },
    { fetch },
  );
  assert.ok(sender);
  const payload = pinterestEvent(purchase, { limitedDataUse: false });
  const refusals = await sender.send([payload, payload], "test");
  assert.deepEqual(refusals, [null, "Invalid event_time"]);
  assert.equal(
    calls[0]?.url,
    "https://api.pinterest.com/v5/ad_accounts/549755885175/events?test=true",
  );
  assert.equal(headersOf(calls[0]).authorization, `Bearer ${token}`);
  assert.equal(bodyOf(calls[0]).data.length, 2);
  assert.doesNotMatch(calls[0]?.url ?? "", new RegExp(token));
  // No test code: recorded for real.
  assert.deepEqual(await sender.send([payload], null), [null]);
  assert.equal(
    calls[1]?.url,
    "https://api.pinterest.com/v5/ad_accounts/549755885175/events",
  );
  await assert.rejects(sender.send([payload], null), (error: PlatformError) => {
    assert.equal(error.kind, "auth");
    assert.equal(error.status, 401);
    assert.equal(error.message, "Authentication failed.");
    return true;
  });
});

test("TikTok: its code over the status, partial success, and the pixel's code", async () => {
  const { calls, fetch } = fakeFetch([
    reply(200, { code: 0, message: "OK", data: {} }),
    reply(200, { code: 20001, message: "Partial success" }),
    reply(200, { code: 40105, message: "Access token is incorrect" }),
    reply(200, { code: 40002, message: "event_time is required" }),
    new TypeError("fetch failed"),
  ]);
  const token = "tiktok-events-token-1234567890";
  const sender = createTiktok(
    { pixelCode: "CABC1234567890XYZ", token },
    { fetch },
  );
  assert.ok(sender);
  const payload = tiktokEvent(purchase, { limitedDataUse: false });
  assert.equal(await sender.send([payload], "TEST12345"), undefined);
  assert.equal(
    calls[0]?.url,
    "https://business-api.tiktok.com/open_api/v1.3/event/track/",
  );
  assert.equal(headersOf(calls[0])["access-token"], token);
  assert.deepEqual(bodyOf(calls[0]), {
    event_source: "web",
    event_source_id: "CABC1234567890XYZ",
    test_event_code: "TEST12345",
    data: [payload],
  });
  assert.equal(await sender.send([payload], null), undefined);
  assert.equal("test_event_code" in bodyOf(calls[1]), false);
  // A 200 that says no.
  await assert.rejects(
    sender.send([payload], null),
    (error: PlatformError) => error.kind === "auth" && error.code === 40105,
  );
  await assert.rejects(
    sender.send([payload], null),
    (error: PlatformError) =>
      error.kind === "event" && error.message === "event_time is required",
  );
  await assert.rejects(
    sender.send([payload], null),
    (error: PlatformError) =>
      error.kind === "transient" && error.message === "Couldn't reach TikTok",
  );
});

test("Google: prices in micros, and a feed row as a ProductInput", () => {
  assert.deepEqual(priceOf("12.50 GBP"), {
    amountMicros: "12500000",
    currencyCode: "GBP",
  });
  assert.deepEqual(priceOf("1200 JPY"), {
    amountMicros: "1200000000",
    currencyCode: "JPY",
  });
  assert.deepEqual(priceOf("0.1234567 USD"), {
    amountMicros: "123456",
    currencyCode: "USD",
  });
  assert.equal(priceOf("twelve pounds"), null);
  assert.equal(priceOf(undefined), null);

  const row: FeedRow = {
    id: "TEE-RED-M",
    item_group_id: "prod_tee",
    title: "Red tee, M",
    description: "A heavy cotton tee.",
    link: "https://shop.example.com/store/product/tee?variant=v1",
    image_link: "https://shop.example.com/media/tee.webp",
    additional_image_link:
      "https://shop.example.com/media/back.webp,https://shop.example.com/media/side.webp",
    availability: "in stock",
    price: "24.00 GBP",
    sale_price: "19.00 GBP",
    brand: "Example Co",
    gtin: "5012345678900",
    condition: "new",
    google_product_category: "212",
    product_type: "Apparel > Tops",
    color: "Red",
    size: "M",
    gender: "unisex",
    age_group: "adult",
    custom_label_0: "Summer",
    custom_label_3: "Bestseller",
  };
  assert.deepEqual(productInputOf(row, { feedLabel: "GB", language: "en" }), {
    offerId: "TEE-RED-M",
    contentLanguage: "en",
    feedLabel: "GB",
    productAttributes: {
      title: "Red tee, M",
      description: "A heavy cotton tee.",
      link: "https://shop.example.com/store/product/tee?variant=v1",
      imageLink: "https://shop.example.com/media/tee.webp",
      additionalImageLinks: [
        "https://shop.example.com/media/back.webp",
        "https://shop.example.com/media/side.webp",
      ],
      availability: "IN_STOCK",
      price: { amountMicros: "24000000", currencyCode: "GBP" },
      salePrice: { amountMicros: "19000000", currencyCode: "GBP" },
      brand: "Example Co",
      gtins: ["5012345678900"],
      condition: "NEW",
      googleProductCategory: "212",
      productTypes: ["Apparel > Tops"],
      itemGroupId: "prod_tee",
      color: "Red",
      size: "M",
      gender: "UNISEX",
      ageGroup: "ADULT",
      customLabel0: "Summer",
      customLabel3: "Bestseller",
    },
  });
  // No barcode: said so, rather than left for Google to guess.
  const unbranded = productInputOf(
    { id: "MUG-01", identifier_exists: "no", availability: "out of stock" },
    { feedLabel: "GB", language: "en" },
  );
  assert.equal(unbranded.productAttributes.identifierExists, false);
  assert.equal(unbranded.productAttributes.availability, "OUT_OF_STOCK");
  assert.equal("gtins" in unbranded.productAttributes, false);
});

test("Google: the service account's key, as downloaded or in base64", () => {
  const key = {
    client_email: "feeds@project.iam.gserviceaccount.com",
    private_key:
      "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----\n",
  };
  const expected = {
    clientEmail: key.client_email,
    privateKey: key.private_key,
  };
  assert.deepEqual(readServiceAccount(JSON.stringify(key)), expected);
  assert.deepEqual(
    readServiceAccount(Buffer.from(JSON.stringify(key)).toString("base64")),
    expected,
  );
  assert.equal(readServiceAccount("not a key"), null);
  assert.equal(
    readServiceAccount(JSON.stringify({ client_email: "x", private_key: "y" })),
    null,
  );
  assert.equal(readServiceAccount(undefined), null);
  assert.deepEqual(
    missingMerchantSettings({
      accountId: "123",
      dataSourceId: null,
      serviceAccount: null,
      serviceAccountBroken: true,
      feedLabel: "GB",
      language: "en",
    }),
    ["GOOGLE_MERCHANT_DATA_SOURCE_ID", "GOOGLE_MERCHANT_SERVICE_ACCOUNT"],
  );
});

test("Google: signs in as the service account, inserts and removes rows", async () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });
  const config: MerchantConfig = {
    accountId: "123456789",
    dataSourceId: "10462800",
    serviceAccount: {
      clientEmail: "feeds@project.iam.gserviceaccount.com",
      privateKey: privateKey
        .export({ type: "pkcs8", format: "pem" })
        .toString(),
    },
    serviceAccountBroken: false,
    feedLabel: "GB",
    language: "en",
  };
  assert.equal(createMerchant({ ...config, dataSourceId: null }), null);
  let clock = new Date("2026-12-04T10:00:00Z");
  const { calls, fetch } = fakeFetch([
    reply(200, { access_token: "ya29.first", expires_in: 3599 }),
    reply(200, { offerId: "TEE-RED-M" }),
    // Removing a row Google no longer has is fine.
    reply(404, { error: { code: 404, message: "Not found" } }),
    reply(200, {}),
    // Near the hour's end: a new token.
    reply(200, { access_token: "ya29.second", expires_in: 3599 }),
    reply(400, {
      error: {
        code: 400,
        message: "[price] Price must be positive",
        status: "INVALID_ARGUMENT",
        details: [
          {
            "@type": "type.googleapis.com/google.rpc.ErrorInfo",
            metadata: { REASON: "INVALID_PRICE_MUST_BE_POSITIVE" },
          },
        ],
      },
    }),
    // A token Google stopped taking early: a new one, once.
    reply(401, { error: { code: 401, message: "Expired" } }),
    reply(200, { access_token: "ya29.third", expires_in: 3599 }),
    reply(200, {}),
    // The project isn't registered with the account: the key's side.
    reply(401, {
      error: {
        code: 401,
        message: "GCP project is not registered with the merchant account",
        status: "UNAUTHENTICATED",
        details: [{ metadata: { REASON: "GCP_NOT_REGISTERED" } }],
      },
    }),
    reply(200, { access_token: "ya29.fourth", expires_in: 3599 }),
    reply(401, {
      error: {
        code: 401,
        message: "GCP project is not registered with the merchant account",
        details: [{ metadata: { REASON: "GCP_NOT_REGISTERED" } }],
      },
    }),
  ]);
  const merchant = createMerchant(config, { fetch, now: () => clock });
  assert.ok(merchant);
  const input = productInputOf(
    { id: "TEE-RED-M", title: "Red tee", price: "24.00 GBP" },
    config,
  );
  await merchant.insert(input);

  // The sign-in: a JWT for the content scope, signed with the key.
  const signIn = new URLSearchParams(String(calls[0]?.init.body));
  assert.equal(calls[0]?.url, "https://oauth2.googleapis.com/token");
  assert.equal(
    signIn.get("grant_type"),
    "urn:ietf:params:oauth:grant-type:jwt-bearer",
  );
  const [header = "", claims = "", signature = ""] =
    signIn.get("assertion")?.split(".") ?? [];
  assert.deepEqual(JSON.parse(Buffer.from(header, "base64url").toString()), {
    alg: "RS256",
    typ: "JWT",
  });
  const said = JSON.parse(Buffer.from(claims, "base64url").toString());
  assert.equal(said.iss, "feeds@project.iam.gserviceaccount.com");
  assert.equal(said.scope, "https://www.googleapis.com/auth/content");
  assert.equal(said.aud, "https://oauth2.googleapis.com/token");
  assert.equal(said.exp - said.iat, 3600);
  assert.ok(
    createVerify("RSA-SHA256")
      .update(`${header}.${claims}`)
      .verify(publicKey, signature, "base64url"),
  );
  // The insert, into the API data source.
  assert.equal(
    calls[1]?.url,
    "https://merchantapi.googleapis.com/products/v1/accounts/123456789/productInputs:insert?dataSource=accounts%2F123456789%2FdataSources%2F10462800",
  );
  assert.equal(headersOf(calls[1]).authorization, "Bearer ya29.first");
  assert.deepEqual(bodyOf(calls[1]), input);

  // Removing: the row's name in base64url, safe whatever its id holds.
  await merchant.remove("TEE/RED~M");
  assert.equal(calls[2]?.init.method, "DELETE");
  assert.match(
    calls[2]?.url ?? "",
    new RegExp(
      `/productInputs/${Buffer.from("en~GB~TEE/RED~M").toString("base64url")}\\?dataSource=`,
    ),
  );
  // The token is kept between calls.
  await merchant.remove("MUG-01");
  assert.equal(headersOf(calls[3]).authorization, "Bearer ya29.first");

  clock = new Date(clock.getTime() + 59 * 60_000);
  await assert.rejects(merchant.insert(input), (error: PlatformError) => {
    assert.equal(error.kind, "event");
    assert.equal(error.code, "INVALID_PRICE_MUST_BE_POSITIVE");
    assert.equal(error.message, "[price] Price must be positive");
    return true;
  });
  assert.equal(calls[4]?.url, "https://oauth2.googleapis.com/token");
  assert.equal(headersOf(calls[5]).authorization, "Bearer ya29.second");

  await merchant.insert(input);
  assert.equal(headersOf(calls[8]).authorization, "Bearer ya29.third");

  await assert.rejects(merchant.insert(input), (error: PlatformError) => {
    assert.equal(error.kind, "auth");
    assert.equal(error.code, "GCP_NOT_REGISTERED");
    return true;
  });
  // Neither the key nor a token is ever in an address.
  for (const call of calls) {
    assert.doesNotMatch(call.url, /ya29|PRIVATE/);
  }
});

test("Google: a key it refuses, and a Google it can't reach", async () => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const config: MerchantConfig = {
    accountId: "123456789",
    dataSourceId: "10462800",
    serviceAccount: {
      clientEmail: "feeds@project.iam.gserviceaccount.com",
      privateKey: privateKey
        .export({ type: "pkcs8", format: "pem" })
        .toString(),
    },
    serviceAccountBroken: false,
    feedLabel: "GB",
    language: "en",
  };
  const { fetch } = fakeFetch([
    reply(400, {
      error: "invalid_grant",
      error_description: "Invalid JWT Signature.",
    }),
    new TypeError("fetch failed"),
  ]);
  const merchant = createMerchant(config, { fetch });
  assert.ok(merchant);
  await assert.rejects(merchant.remove("TEE-RED-M"), (error: PlatformError) => {
    assert.equal(error.kind, "auth");
    assert.equal(error.code, "invalid_grant");
    assert.equal(error.message, "Invalid JWT Signature.");
    return true;
  });
  await assert.rejects(
    merchant.remove("TEE-RED-M"),
    (error: PlatformError) =>
      error.kind === "transient" && error.message === "Couldn't reach Google",
  );
  // A key that can't sign: the key's fault, said without it.
  const broken = createMerchant(
    {
      ...config,
      serviceAccount: {
        clientEmail: "feeds@project.iam.gserviceaccount.com",
        privateKey:
          "-----BEGIN PRIVATE KEY-----\nnope\n-----END PRIVATE KEY-----",
      },
    },
    { fetch: fakeFetch([]).fetch },
  );
  await assert.rejects(
    broken?.remove("TEE-RED-M") ?? Promise.resolve(),
    (error: PlatformError) =>
      error.kind === "auth" && !error.message.includes("nope"),
  );
});
