/*
 * The store's overlay starters (PRD 95, part C), without a database: free
 * delivery's amount and lines, a code's terms and words, product pages and
 * their stock, the back in stock email, and what the gallery and publishing
 * make of the starters' blocks.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  discountCodeBlockName,
  discountCodesIn,
  discountTerms,
  discountValueText,
  discountWords,
  freeDeliveryBlockName,
  freeDeliveryDefaults,
  freeDeliveryFor,
  freeDeliveryState,
  hasUnchosenDiscountCode,
  overlayPlaceholdersIn,
  overlayPublishProblems,
  overlayStarterContent,
  overlayStarterDestinations,
  overlayStarterList,
  overlayStarterSettings,
  type PageContent,
  type PublicDiscount,
  productSlugFromPath,
  productSoldOut,
  type ShippingZone,
  withOverlaySamples,
  withOverlayWords,
} from "@repo/contracts";
import { backInStockEmail } from "../../src/modules/store/promos.js";

const zone = (
  countries: ShippingZone["countries"],
  ...freeOver: (number | null)[]
): ShippingZone => ({
  name: countries.join(" "),
  countries,
  rates: freeOver.map((amount, index) => ({
    name: `Rate ${index}`,
    amount: 495,
    freeOver: amount,
  })),
});

test("free delivery: the zone's lowest free-over amount, or the one that holds everywhere", () => {
  const zones = [zone(["GB"], 5000, null, 3000), zone(["FR", "DE"], 8000)];
  // A zone's cheapest way to ship free.
  assert.equal(freeDeliveryFor(zones, "GB"), 3000);
  assert.equal(freeDeliveryFor(zones, "DE"), 8000);
  // Unknown, or a country the store doesn't ship to: the highest, which
  // ships free wherever they are.
  assert.equal(freeDeliveryFor(zones, null), 8000);
  assert.equal(freeDeliveryFor(zones, "US"), 8000);
  // A zone with no free rate: nothing there, and nothing that holds
  // everywhere.
  const some = [zone(["GB"], 5000), zone(["US"], null)];
  assert.equal(freeDeliveryFor(some, "US"), null);
  assert.equal(freeDeliveryFor(some, "GB"), 5000);
  assert.equal(freeDeliveryFor(some, null), null);
  // A store with no zones charges no delivery: there's no amount to reach.
  assert.equal(freeDeliveryFor([], "GB"), null);
});

test("free delivery says the offer, then what's left with how far along, then that it's reached", () => {
  const reach = { amount: 5000, currency: "GBP" };
  assert.deepEqual(freeDeliveryState(freeDeliveryDefaults, reach, null), {
    stage: "offer",
    text: "Free delivery on orders over £50.00",
  });
  assert.deepEqual(freeDeliveryState(freeDeliveryDefaults, reach, 0), {
    stage: "offer",
    text: "Free delivery on orders over £50.00",
  });
  assert.deepEqual(freeDeliveryState(freeDeliveryDefaults, reach, 3500), {
    stage: "away",
    text: "You're £15.00 away from free delivery",
    progress: 0.7,
  });
  assert.deepEqual(freeDeliveryState(freeDeliveryDefaults, reach, 5000), {
    stage: "reached",
    text: "Your order ships free",
  });
  // A line left empty says nothing at that stage (the cart reminder's).
  assert.equal(
    freeDeliveryState({ ...freeDeliveryDefaults, offer: "" }, reach, null).text,
    "",
  );
  // Both words, in any line; the currency's own decimals.
  assert.equal(
    freeDeliveryState(
      { ...freeDeliveryDefaults, away: "{left} to go of {amount}" },
      { amount: 5000, currency: "JPY" },
      1200,
    ).text,
    "¥3,800 to go of ¥5,000",
  );
});

const code = (more: Partial<PublicDiscount> = {}): PublicDiscount => ({
  code: "WELCOME20",
  kind: "percent",
  value: 20,
  currency: "GBP",
  minimum: null,
  expiresAt: null,
  ...more,
});

test("a code says what it takes off, its minimum and when it ends", () => {
  assert.equal(discountValueText(code()), "20%");
  assert.equal(
    discountValueText(code({ kind: "amount", value: 1000 })),
    "£10.00",
  );
  assert.equal(discountTerms(code()), "20% off");
  assert.equal(
    discountTerms(
      code({ minimum: 3000, expiresAt: "2026-12-31T23:59:00.000Z" }),
    ),
    "20% off orders over £30.00, until 31 December 2026",
  );
  assert.deepEqual(discountWords(code({ kind: "amount", value: 500 })), {
    "{code}": "WELCOME20",
    "{discount}": "£5.00",
  });
});

const node = (resolvedName: string, props: Record<string, unknown>) => ({
  type: { resolvedName },
  props,
  nodes: [],
  linkedNodes: {},
  parent: "ROOT",
  isCanvas: false,
  displayName: resolvedName,
  custom: {},
  hidden: false,
});
const content = (nodes: Record<string, ReturnType<typeof node>>) =>
  nodes as unknown as PageContent;

test("an overlay's codes, and whether one is still to choose", () => {
  const chosen = content({
    a: node(discountCodeBlockName, { code: "WELCOME20" }),
    b: node(discountCodeBlockName, { code: "WELCOME20" }),
    c: node(discountCodeBlockName, { code: "SPRING" }),
    d: node("Text", { text: "{code}" }),
  });
  assert.deepEqual(discountCodesIn(chosen), ["WELCOME20", "SPRING"]);
  assert.equal(hasUnchosenDiscountCode(chosen), false);
  // Empty, missing or not a code a store keeps: not chosen.
  for (const props of [{ code: "" }, {}, { code: "lower" }]) {
    const one = content({ a: node(discountCodeBlockName, props) });
    assert.deepEqual(discountCodesIn(one), []);
    assert.equal(hasUnchosenDiscountCode(one), true);
  }
  assert.deepEqual(discountCodesIn(undefined), []);
  // The site fills {code} and {discount} in every layer.
  const filled = withOverlayWords(chosen, discountWords(code()));
  assert.equal(
    (filled.d?.props as { text?: string } | undefined)?.text,
    "WELCOME20",
  );
});

test("publishing doesn't ask for the words a code or Free delivery fills in", () => {
  const offer = content({
    a: node(freeDeliveryBlockName, { ...freeDeliveryDefaults }),
    b: node("Text", { text: "{discount} off, or {amount} for {event}" }),
  });
  // {amount} is Free delivery's own word only inside it.
  assert.deepEqual(overlayPlaceholdersIn(offer), [
    "{discount}",
    "{amount}",
    "{event}",
  ]);
  const withCode = content({
    ...(offer as unknown as Record<string, ReturnType<typeof node>>),
    c: node(discountCodeBlockName, { code: "WELCOME20" }),
  });
  assert.deepEqual(overlayPlaceholdersIn(withCode), ["{amount}", "{event}"]);
});

test("a product page's slug, and whether anything of a product can be bought", () => {
  assert.equal(productSlugFromPath("/products/linen-shirt"), "linen-shirt");
  assert.equal(productSlugFromPath("/products/linen-shirt/"), "linen-shirt");
  assert.equal(productSlugFromPath("/products/"), null);
  assert.equal(productSlugFromPath("/products/a/b"), null);
  assert.equal(productSlugFromPath("/productsx"), null);
  assert.equal(productSlugFromPath("/shop/linen"), null);
  assert.equal(productSlugFromPath("/pricing"), null);
  const variant = (available: boolean, inStock: boolean) => ({
    available,
    inStock,
  });
  const product = (...variants: ReturnType<typeof variant>[]) =>
    ({ variants }) as Parameters<typeof productSoldOut>[0];
  assert.equal(productSoldOut(product(variant(true, false))), true);
  assert.equal(
    productSoldOut(product(variant(true, false), variant(false, true))),
    true,
  );
  assert.equal(
    productSoldOut(product(variant(true, false), variant(true, true))),
    false,
  );
  assert.equal(productSoldOut(product()), true);
});

test("the back in stock email names the product and escapes it", () => {
  const email = backInStockEmail(
    "Shirt <b>& tie</b>",
    "https://example.com/products/shirt?a=1&b=2",
  );
  assert.equal(email.subject, "Shirt <b>& tie</b> is back in stock");
  assert.match(email.body, /https:\/\/example\.com\/products\/shirt\?a=1&b=2/);
  assert.match(email.body, /only email we'll send/);
  assert.ok(!email.html.includes("<b>"));
  assert.match(email.html, /Shirt &lt;b&gt;&amp; tie&lt;\/b&gt;/);
  assert.match(
    email.html,
    /href="https:\/\/example\.com\/products\/shirt\?a=1&amp;b=2"/,
  );
});

test("the shop starters: their rules, blocks, stock step and gallery samples", () => {
  const shop = overlayStarterList.filter((item) => item.goal === "shop");
  assert.deepEqual(shop.map((item) => item.id).sort(), [
    "back-in-stock",
    "cart-reminder",
    "first-order",
    "free-delivery",
  ]);
  const types = (id: (typeof shop)[number]["id"]) =>
    overlayStarterSettings(id).audience.conditions.map((condition) =>
      "type" in condition ? condition.type : "group",
    );
  assert.deepEqual(types("free-delivery"), ["freeDelivery"]);
  assert.deepEqual(types("cart-reminder"), ["visitor", "cart"]);
  assert.deepEqual(types("back-in-stock"), ["soldOut"]);
  assert.deepEqual(types("first-order"), ["ordered"]);
  // Never on the cart or at checkout.
  for (const item of shop)
    assert.deepEqual(overlayStarterSettings(item.id).pages.exclude, [
      "/cart",
      "/checkout/*",
    ]);
  assert.deepEqual(overlayStarterDestinations("back-in-stock"), [
    { kind: "stock" },
  ]);
  // The first-order discount isn't shown until a code is chosen, which
  // publishing says, and asks for nothing once one is.
  const first = overlayStarterContent("first-order");
  assert.equal(hasUnchosenDiscountCode(first), true);
  const noChecks = { linked: true, missingTargets: [], forms: [] };
  const problems = (layers: PageContent) =>
    overlayPublishProblems(
      overlayStarterSettings("first-order"),
      noChecks,
      null,
      layers,
    ).map((problem) => problem.code);
  assert.deepEqual(problems(first), ["code-unset"]);
  const chosen = JSON.parse(
    JSON.stringify(first).replace('"code":""', '"code":"WELCOME20"'),
  ) as PageContent;
  assert.deepEqual(problems(chosen), []);
  // The gallery shows a sample store: £50.00 free over, WELCOME20.
  const text = (id: (typeof shop)[number]["id"]) =>
    JSON.stringify(withOverlaySamples(overlayStarterContent(id)));
  assert.match(
    text("free-delivery"),
    /"sample":\{"amount":5000,"currency":"GBP"\}/,
  );
  assert.match(text("first-order"), /"discount":\{"code":"WELCOME20"/);
  assert.match(text("first-order"), /20% off your first order/);
  // And publishing asks only for the code (Free delivery fills its words).
  assert.deepEqual(
    overlayPlaceholdersIn(overlayStarterContent("free-delivery")),
    [],
  );
  assert.deepEqual(
    overlayPlaceholdersIn(overlayStarterContent("cart-reminder")),
    [],
  );
});
