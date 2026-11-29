import assert from "node:assert/strict";
import test from "node:test";
import {
  countriesByName,
  countryBreakdown,
  countryCodes,
  countryFlag,
  countryHeaderSchema,
  countryName,
  experimentCreateSchema,
  experimentSegmentSchema,
  isPageRuleAudience,
  normaliseCountry,
  pageRuleAudienceName,
  pageRuleCreateSchema,
  segmentValueLabel,
} from "@repo/contracts";
import {
  groupCountries,
  visitorCountry,
} from "../../src/modules/experiments/country.js";

// Country targeting (PRD 61).

test("a country header's value becomes an uppercase ISO code or nothing", () => {
  assert.equal(normaliseCountry("DE"), "DE");
  assert.equal(normaliseCountry("de"), "DE");
  assert.equal(normaliseCountry(" gb \n"), "GB");
  assert.equal(normaliseCountry("XK"), "XK", "Kosovo, as Cloudflare sends it");
  // Proxies' placeholders and anything else that isn't a country.
  for (const value of [
    "XX",
    "T1",
    "EU",
    "AP",
    "ZZ",
    "A1",
    "",
    "   ",
    "DEU",
    "D",
    "D E",
    "DE,FR",
    "../",
    "🇩🇪",
  ])
    assert.equal(normaliseCountry(value), null, JSON.stringify(value));
  assert.equal(normaliseCountry(null), null);
  assert.equal(normaliseCountry(undefined), null);
});

test("the code list is ISO's two-letter codes, sorted, without duplicates", () => {
  assert.equal(countryCodes.length, 250, "249 ISO codes and XK");
  assert.equal(new Set(countryCodes).size, countryCodes.length);
  assert.deepEqual([...countryCodes].sort(), [...countryCodes]);
  for (const code of countryCodes) assert.match(code, /^[A-Z]{2}$/);
});

test("countries have names and flags for the picker", () => {
  assert.equal(countryName("DE"), "Germany");
  assert.equal(countryName("GB"), "United Kingdom");
  assert.equal(countryFlag("DE"), "🇩🇪");
  assert.equal(countryFlag("de"), "");
  const sorted = countriesByName();
  assert.equal(sorted.length, countryCodes.length);
  assert.equal(sorted[0]?.code, "AF", "Afghanistan first, by name");
  assert.ok(sorted.every((country) => country.name !== country.code));
});

test("the header setting takes a header name, lowercased, or nothing", () => {
  assert.equal(countryHeaderSchema.parse(" CF-IPCountry "), "cf-ipcountry");
  assert.equal(countryHeaderSchema.parse(""), "");
  for (const bad of [
    "cf ipcountry",
    "x:country",
    "-lead",
    "x".repeat(65),
    // The visitor's browser sets these.
    "cookie",
    "Accept-Language",
    "user-agent",
    "x-forwarded-for",
  ])
    assert.equal(countryHeaderSchema.safeParse(bad).success, false, bad);
});

test("the visitor's country is read only from the named header", async () => {
  const headers = new Headers({
    "cf-ipcountry": "fr",
    "x-vercel-ip-country": "US",
    "x-bad": "XX",
  });
  const named = (name: string) => () => Promise.resolve(name);
  assert.equal(await visitorCountry(headers, named("cf-ipcountry")), "FR");
  assert.equal(
    await visitorCountry(headers, named("x-vercel-ip-country")),
    "US",
  );
  // Off, missing, a placeholder, or no settings at all: unknown.
  assert.equal(await visitorCountry(headers, named("")), null);
  assert.equal(await visitorCountry(headers, named("x-missing")), null);
  assert.equal(await visitorCountry(headers, named("x-bad")), null);
  assert.equal(await visitorCountry(headers, undefined), null);
  // Settings that fail to load, or a name the Fetch API refuses, are unknown.
  assert.equal(
    await visitorCountry(headers, () => Promise.reject(new Error("down"))),
    null,
  );
  assert.equal(await visitorCountry(headers, named("bad name")), null);
});

test("audience rules take any country, by code", () => {
  assert.ok(isPageRuleAudience("country", "DE"));
  assert.ok(!isPageRuleAudience("country", "de"));
  assert.ok(!isPageRuleAudience("country", "XX"));
  assert.ok(!isPageRuleAudience("country", "unknown"));
  assert.ok(!isPageRuleAudience("device", "DE"));
  assert.equal(pageRuleAudienceName("country", "DE"), "visitors in Germany");
  const rule = {
    experimentId: "e1",
    variantId: "v1",
    segment: "country",
  } as const;
  assert.ok(pageRuleCreateSchema.safeParse({ ...rule, value: "JP" }).success);
  assert.ok(!pageRuleCreateSchema.safeParse({ ...rule, value: "XX" }).success);
  assert.ok(
    !pageRuleCreateSchema.safeParse({ ...rule, segment: "source", value: "JP" })
      .success,
  );
});

test("country is a segment and a bandit context, and labels read as names", () => {
  assert.ok(experimentSegmentSchema.safeParse("country").success);
  const bandit = experimentCreateSchema.safeParse({
    name: "Pricing by market",
    kind: "page",
    pageId: "p1",
    goal: { type: "signup" },
    allocation: "bandit",
    context: "country",
  });
  assert.ok(bandit.success, JSON.stringify(bandit.error?.issues));
  const split = experimentCreateSchema.safeParse({
    name: "Pricing by market",
    kind: "page",
    pageId: "p1",
    goal: { type: "signup" },
    allocation: "split",
    context: "country",
  });
  assert.ok(!split.success, "only a bandit learns per country");
  assert.equal(segmentValueLabel("country", "DE"), "Germany");
  assert.equal(segmentValueLabel("country", "other"), "Other countries");
  assert.equal(segmentValueLabel("country", "unknown"), "Not recorded");
  assert.equal(segmentValueLabel("source", "other"), "Other sites");
});

const counts = (visitors: number, conversions = 0) => ({
  visitors,
  conversions,
  payers: 0,
  revenue: 0,
});

test("small countries are added up as other, largest first", () => {
  // 750 visitors: ten countries over 2%, three tiny ones, some unknown.
  const totals = new Map<string, Map<string, ReturnType<typeof counts>>>();
  const add = (value: string, a: number, b: number) =>
    totals.set(
      value,
      new Map([
        ["a", counts(a, 1)],
        ["b", counts(b, 2)],
      ]),
    );
  const big = ["US", "GB", "DE", "FR", "CA", "AU", "NL", "SE", "ES", "IT"];
  for (const [index, code] of big.entries())
    add(code, 50 - index * 2, 40 - index * 2);
  add("JP", 3, 2);
  add("BR", 2, 2);
  add("NZ", 1, 0);
  add("unknown", 10, 10);
  const all = [...totals.values()].reduce(
    (sum, group) =>
      sum + [...group.values()].reduce((n, c) => n + c.visitors, 0),
    0,
  );
  const order = groupCountries(totals);
  assert.equal(order.length, countryBreakdown.rows + 2);
  assert.deepEqual(order.slice(0, countryBreakdown.rows), big.slice(0, 8));
  assert.deepEqual(order.slice(-2), ["other", "unknown"]);
  // Other adds up the rest per variant, so the groups still add up.
  const other = totals.get("other");
  assert.equal(other?.get("a")?.visitors, 34 + 32 + 3 + 2 + 1);
  assert.equal(other?.get("b")?.conversions, 2 * 5);
  const after = order.reduce(
    (sum, value) =>
      sum +
      [...(totals.get(value)?.values() ?? [])].reduce(
        (n, c) => n + c.visitors,
        0,
      ),
    0,
  );
  assert.equal(after, all);
  assert.ok(!totals.has("JP"));
});

test("a test with few countries keeps each, and a lone small one isn't 'other'", () => {
  const few = new Map([
    ["DE", new Map([["a", counts(60)]])],
    ["FR", new Map([["a", counts(39)]])],
    ["JP", new Map([["a", counts(1)]])],
  ]);
  assert.deepEqual(groupCountries(few), ["DE", "FR", "JP"]);
  assert.ok(!few.has("other"));
  const none = new Map([["unknown", new Map([["a", counts(5)]])]]);
  assert.deepEqual(groupCountries(none), ["unknown"]);
  assert.deepEqual(groupCountries(new Map()), []);
});

test("shares count only visitors whose country is known", () => {
  // A test that ran long before the header was named: mostly unknown.
  const totals = new Map<string, Map<string, ReturnType<typeof counts>>>([
    ["DE", new Map([["a", counts(30, 1)]])],
    ["FR", new Map([["a", counts(20, 1)]])],
    ["GB", new Map([["a", counts(15, 1)]])],
    ["unknown", new Map([["a", counts(5000, 10)]])],
  ]);
  assert.deepEqual(groupCountries(totals), ["DE", "FR", "GB", "unknown"]);
});
