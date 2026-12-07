/*
 * Localised site pages (PRD 54): language addresses, the shared text walker
 * agents translate through, hreflang in the head and the sitemap, and
 * `<html lang>` on a rendered page.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  headFor,
  headHtml,
  hreflangLinks,
  languageTag,
  linkTargets,
  localisedPath,
  ogLocale,
  type PageContent,
  pageAlternates,
  sameLinks,
  setTextAt,
  siteLanguagesInputSchema,
  splitLanguage,
  stripeLocale,
  type TextTree,
  textFields,
} from "@repo/contracts";
import type Stripe from "stripe";
import { createStripeGateway } from "../../src/modules/billing/stripe.js";
import { translationFields } from "../../src/modules/pages/translations.js";
import { sitemapXml } from "../../src/modules/seo/files.js";
import {
  composePage,
  type RenderResult,
} from "../../src/modules/seo/renderer.js";
import { pagesSource } from "../../src/modules/seo/sources.js";

const origin = "https://example.com";

test("a language prefix is split off only for the site's languages", () => {
  assert.deepEqual(splitLanguage("/fr/pricing", ["fr", "de"]), {
    language: "fr",
    path: "/pricing",
  });
  assert.deepEqual(splitLanguage("/FR", ["fr"]), { language: "fr", path: "/" });
  assert.deepEqual(splitLanguage("/fr/pricing", ["de"]), {
    language: null,
    path: "/fr/pricing",
  });
  assert.deepEqual(splitLanguage("/", ["fr"]), { language: null, path: "/" });
  assert.equal(localisedPath("fr", "home"), "/fr");
  assert.equal(localisedPath("pt-br", "pricing"), "/pt-br/pricing");
  assert.equal(localisedPath(null, "pricing"), "/pricing");
  assert.equal(languageTag("zh-tw"), "zh-TW");
  assert.equal(stripeLocale("pt-br"), "pt-BR");
  assert.equal(stripeLocale("klingon"), undefined);
  assert.equal(stripeLocale(undefined), undefined);
});

test("the site's languages are listed once and never repeat the default", () => {
  assert.ok(
    siteLanguagesInputSchema.safeParse({
      defaultLanguage: "en",
      languages: ["fr", "de"],
    }).success,
  );
  for (const languages of [["fr", "fr"], ["en"], ["xx"]])
    assert.equal(
      siteLanguagesInputSchema.safeParse({ defaultLanguage: "en", languages })
        .success,
      false,
      languages.join(),
    );
});

const content = {
  ROOT: { type: { resolvedName: "Page" }, props: {}, nodes: ["hero"] },
  hero: {
    type: { resolvedName: "Hero" },
    nodes: [],
    props: {
      title: "Ship faster",
      body: "Everything a team needs.",
      align: "center",
      primary: { label: "Start free", href: "/sign-up" },
      image: { src: "https://cdn.example.com/a.png", alt: "The dashboard" },
      items: ["Fast setup", "/not-text", "small"],
      // One lowercase word is still words under a prop that holds them.
      period: "monthly",
      plan: { label: "free", icon: "layers" },
    },
  },
} as unknown as PageContent;

test("only words are read for translating, and they go back to the same props", () => {
  const tree = content as unknown as TextTree;
  const fields = textFields(tree);
  assert.deepEqual(
    fields.map((field) => field.key),
    [
      "hero:title",
      "hero:body",
      "hero:primary.label",
      "hero:image.alt",
      "hero:items.0",
      "hero:period",
      "hero:plan.label",
    ],
  );
  assert.equal(fields[0]?.label, "Hero title");
  // Section tests leave image descriptions alone; translations don't.
  assert.ok(
    !textFields(tree, { skip: ["alt", "image"] }).some((field) =>
      field.key.includes("alt"),
    ),
  );
  const copy = structuredClone(tree);
  assert.equal(setTextAt(copy, "hero:title", "Livrez plus vite"), true);
  assert.equal(setTextAt(copy, "hero:items.0", "Installation rapide"), true);
  // Only a string that's there is replaced.
  assert.equal(setTextAt(copy, "hero:primary.missing", "x"), false);
  assert.equal(setTextAt(copy, "missing:title", "x"), false);
  const props = copy.hero?.props as {
    title: string;
    items: string[];
    align: string;
  };
  assert.equal(props.title, "Livrez plus vite");
  assert.deepEqual(props.items, ["Installation rapide", "/not-text", "small"]);
  assert.equal(props.align, "center");
  assert.equal(
    (tree.hero?.props as { title?: string } | undefined)?.title,
    "Ship faster",
    "the original is untouched",
  );
  // The page's title and description lead, under keys no block has.
  assert.deepEqual(
    translationFields({ title: "Pricing", description: "", content })
      .slice(0, 2)
      .map((field) => field.key),
    ["@title", "hero:title"],
  );
});

test("a rewrite must keep every link address", () => {
  const body =
    'Read [the guide](/docs/start) or [pricing](https://example.com/pricing "Plans"), or https://example.com/help.';
  assert.deepEqual(linkTargets(body), [
    "/docs/start",
    "https://example.com/help",
    "https://example.com/pricing",
  ]);
  assert.ok(
    sameLinks(
      body,
      "Lisez [le guide](/docs/start), [les tarifs](https://example.com/pricing) ou https://example.com/help.",
    ),
  );
  assert.ok(
    !sameLinks(
      body,
      "Lisez [le guide](/fr/docs/start), [les tarifs](https://example.com/pricing) ou https://example.com/help.",
    ),
  );
  assert.ok(!sameLinks(body, "Lisez le guide."));
  assert.ok(sameLinks("Start free", "Commencer"));
});

const alternates = [
  { hreflang: "en", path: "/pricing" },
  { hreflang: "fr", path: "/fr/pricing" },
  { hreflang: "x-default", path: "/pricing" },
];

test("one builder lists a page's languages, x-default last", () => {
  const languages = pageAlternates("pricing", "en", ["fr"]);
  assert.deepEqual(languages, [
    { language: "en", path: "/pricing", isDefault: true },
    { language: "fr", path: "/fr/pricing", isDefault: false },
  ]);
  assert.deepEqual(hreflangLinks(languages), alternates);
  assert.deepEqual(hreflangLinks(pageAlternates("pricing", "en", [])), []);
});

test("a translated page's head says its language and links every language", () => {
  const head = headFor({
    origin,
    path: "/fr/pricing",
    title: "Tarifs",
    description: "Formules",
    locale: ogLocale("fr"),
    alternates,
  });
  assert.deepEqual(head.links, [
    { rel: "canonical", href: `${origin}/fr/pricing` },
    { rel: "alternate", hrefLang: "en", href: `${origin}/pricing` },
    { rel: "alternate", hrefLang: "fr", href: `${origin}/fr/pricing` },
    { rel: "alternate", hrefLang: "x-default", href: `${origin}/pricing` },
  ]);
  assert.ok(
    head.meta.some(
      (m) =>
        "property" in m && m.property === "og:locale" && m.content === "fr_FR",
    ),
  );
  const html = headHtml(head);
  assert.match(
    html,
    /<link data-ssr-head rel="alternate" hreflang="x-default" href="https:\/\/example\.com\/pricing">/,
  );
  // Open Graph wants language_TERRITORY for every language.
  assert.equal(ogLocale("pt-br"), "pt_BR");
  assert.equal(ogLocale("es-419"), "es_LA");
  assert.equal(ogLocale("zh"), "zh_CN");
  assert.equal(ogLocale("en"), "en_US");
  assert.equal(ogLocale("xx"), undefined);
  const brazil = headFor({
    origin,
    path: "/pt-br",
    title: "",
    description: "",
    locale: ogLocale("pt-br"),
  });
  assert.ok(
    brazil.meta.some(
      (m) =>
        "property" in m && m.property === "og:locale" && m.content === "pt_BR",
    ),
  );
});

test("the sitemap lists each language with its alternates", () => {
  const xml = sitemapXml(origin, [
    {
      path: "/pricing",
      title: "",
      description: "",
      lastmod: "2026-11-01",
      alternates,
    },
    {
      path: "/fr/pricing",
      title: "",
      description: "",
      lastmod: "2026-11-02",
      alternates,
    },
    { path: "/about", title: "", description: "", lastmod: "2026-11-03" },
  ]);
  assert.match(xml, /xmlns:xhtml="http:\/\/www\.w3\.org\/1999\/xhtml"/);
  assert.match(
    xml,
    /<loc>https:\/\/example\.com\/fr\/pricing<\/loc><lastmod>2026-11-02<\/lastmod><xhtml:link rel="alternate" hreflang="en" href="https:\/\/example\.com\/pricing"\/>/,
  );
  assert.match(
    xml,
    /<loc>https:\/\/example\.com\/about<\/loc><lastmod>2026-11-03<\/lastmod><\/url>/,
  );
  // Without languages the sitemap stays as it was.
  assert.ok(
    !sitemapXml(origin, [
      { path: "/", title: "", description: "", lastmod: "2026-11-01" },
    ]).includes("xhtml"),
  );
});

test("published translations in the site's languages join the sitemap", async () => {
  const page = {
    slug: "pricing",
    title: "Pricing",
    description: "Plans",
    updatedAt: "2026-11-01T00:00:00.000Z",
    content,
    translations: [
      {
        language: "fr",
        title: "Tarifs",
        description: "Formules",
        updatedAt: "2026-11-02T00:00:00.000Z",
        content,
      },
    ],
    alternates: pageAlternates("pricing", "en", ["fr"]),
  };
  const source = pagesSource((async () => [page]) as unknown as Parameters<
    typeof pagesSource
  >[0]);
  const entries = await source.entries();
  assert.deepEqual(
    entries.map((entry) => entry.path),
    ["/pricing", "/fr/pricing"],
  );
  assert.equal(entries[1]?.title, "Tarifs");
  assert.deepEqual(entries[0]?.alternates, alternates);
  assert.deepEqual(entries[1]?.alternates, alternates);
  // A page with no translations has no alternates.
  const plain = pagesSource((async () => [
    {
      ...page,
      translations: [],
      alternates: pageAlternates("pricing", "en", []),
    },
  ]) as unknown as Parameters<typeof pagesSource>[0]);
  assert.equal((await plain.entries())[0]?.alternates, undefined);
});

const template = {
  html: '<!doctype html><html lang="en"><head><title>Workspace</title></head><body><div id="root"></div></body></html>',
  css: [],
};
const rendered = (lang?: string): RenderResult => ({
  status: 200,
  html: "<main>Bonjour</main>",
  head: { meta: [], links: [] },
  css: "",
  state: {},
  holdMain: false,
  lang,
});

test("a rendered page carries its own language on <html>", () => {
  // The template's own lang is kept for the client to put back.
  assert.match(
    composePage(template, rendered("fr")),
    /<html lang="fr" data-template-lang="en">/,
  );
  assert.match(
    composePage(template, rendered("zh-TW")),
    /<html lang="zh-TW" data-template-lang="en">/,
  );
  assert.match(composePage(template, rendered()), /<html lang="en">/);
  // Anything that isn't a tag is ignored.
  assert.match(
    composePage(template, rendered('fr" onload="x')),
    /<html lang="en">/,
  );
  // A shell without a lang attribute gets one.
  assert.match(
    composePage(
      { ...template, html: template.html.replace(' lang="en"', "") },
      rendered("de"),
    ),
    /<html lang="de">/,
  );
});

test("Checkout opens in the visitor's language, or lets Stripe choose", async () => {
  const sessions: Record<string, unknown>[] = [];
  const stripe = {
    checkout: {
      sessions: {
        async create(params: Record<string, unknown>) {
          sessions.push(params);
          return { url: "https://checkout.stripe.com/c/pay/cs_test" };
        },
      },
    },
  } as unknown as Stripe;
  const gateway = createStripeGateway(stripe);
  const input = {
    customerId: "cus_1",
    priceId: "price_1",
    organizationId: "org_1",
    userId: "user_1",
    plan: "pro" as const,
    quantity: 1,
    trialDays: 0,
    successUrl: "https://example.com/ok",
    cancelUrl: "https://example.com/no",
  };
  await gateway.createCheckout({ ...input, locale: "fr" });
  await gateway.createCheckout(input);
  assert.equal(sessions[0]?.locale, "fr");
  assert.equal(sessions[1]?.locale, "auto");
  // A note (the demo's "Sample plan" line) shows over the pay button;
  // without one, Checkout is as Stripe has it.
  assert.equal(sessions[1]?.custom_text, undefined);
  await gateway.createCheckout({ ...input, note: "Sample plan." });
  assert.deepEqual(sessions[2]?.custom_text, {
    submit: { message: "Sample plan." },
  });
});
