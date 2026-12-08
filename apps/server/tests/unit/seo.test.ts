import assert from "node:assert/strict";
import test from "node:test";
import {
  headFor,
  headHtml,
  reservedPaths,
  sitePageStructuredData,
  siteSettingsInputSchema,
  siteTemplate,
  templateContent,
} from "@repo/contracts";
import { Hono } from "hono";
import {
  llmsFullTxt,
  llmsTxt,
  robotsTxt,
  type SeoEntry,
  sitemapXml,
} from "../../src/modules/seo/files.js";
import {
  type Card,
  cardPath,
  clip,
  createShareCards,
  drawCard,
} from "../../src/modules/seo/og.js";
import {
  composePage,
  composeShell,
  createRenderer,
  markSignedIn,
  type RenderFunction,
  type RenderResult,
  stylesFor,
} from "../../src/modules/seo/renderer.js";
import { pageUrl, seoRoutes } from "../../src/modules/seo/routes.js";
import { siteInfo, toolsSource } from "../../src/modules/seo/sources.js";

const origin = "https://example.com";
const identity = { name: "Acme", summary: "Tools for teams." };
const entries: SeoEntry[] = [
  {
    path: "/",
    title: "Acme",
    description: "Home",
    lastmod: "2026-11-01T10:00:00.000Z",
    text: "Welcome",
  },
  {
    path: "/pricing",
    title: "Pricing & plans",
    description: "",
    lastmod: "2026-11-02T10:00:00.000Z",
  },
];

const template = {
  html: '<!doctype html><html><head><title>Workspace</title><meta name="description" content="App"><script type="module" src="/assets/index.js"></script><link rel="stylesheet" href="/assets/index.css"></head><body><div id="boot-loading" class="boot"></div><div id="root"></div></body></html>',
  css: ["/assets/index.css", "/assets/resolver.css"],
};

const result = (over: Partial<RenderResult> = {}): RenderResult => ({
  status: 200,
  html: "<main><h1>Pricing</h1></main>",
  head: headFor({
    origin,
    path: "/pricing",
    title: "Pricing",
    description: "Plans",
  }),
  css: ".lp-a{color:red}",
  state: { queries: [{ text: "</script><script>alert(1)</script>" }] },
  holdMain: false,
  ...over,
});

test("robots.txt welcomes crawlers, keeps them out of the app and names the sitemap", () => {
  const text = robotsTxt(origin, {
    ...identity,
    robots: "User-agent: X\nDisallow: /",
  });
  assert.match(text, /^User-agent: \*$/m);
  assert.match(text, /^Allow: \/$/m);
  assert.match(text, /^Disallow: \/admin\/$/m);
  assert.match(text, /^Disallow: \/account\/$/m);
  assert.match(text, /^Disallow: \/dashboard\/$/m);
  assert.match(text, /^Disallow: \/organisation\/$/m);
  assert.match(text, /^Disallow: \/organisation\$$/m);
  // A feature page's Try it signs in with a query (PRD 106).
  assert.match(text, /^Disallow: \/sign-in\?$/m);
  // Reserved for a public section, not an app screen.
  assert.doesNotMatch(text, /Disallow: \/tools/);
  assert.match(text, /^User-agent: X$/m);
  assert.match(text, /^Sitemap: https:\/\/example\.com\/sitemap\.xml$/m);
});

test("the sitemap lists each entry with its day of last change, escaped", () => {
  const xml = sitemapXml(origin, [
    ...entries,
    {
      path: "/a&b",
      title: "",
      description: "",
      lastmod: "2026-11-03T00:00:00Z",
    },
  ]);
  assert.match(
    xml,
    /<loc>https:\/\/example\.com\/<\/loc><lastmod>2026-11-01<\/lastmod>/,
  );
  assert.match(xml, /<loc>https:\/\/example\.com\/pricing<\/loc>/);
  assert.match(xml, /<loc>https:\/\/example\.com\/a&amp;b<\/loc>/);
});

test("llms.txt names the site and links each page; llms-full.txt carries the words", () => {
  const short = llmsTxt(origin, identity, entries);
  assert.match(short, /^# Acme\n\n> Tools for teams\./);
  assert.match(short, /^- \[Acme\]\(https:\/\/example\.com\/\): Home$/m);
  assert.match(
    short,
    /^- \[Pricing & plans\]\(https:\/\/example\.com\/pricing\)$/m,
  );
  const full = llmsFullTxt(origin, identity, entries);
  assert.match(
    full,
    /## Acme\n\nURL: https:\/\/example\.com\/\n\nHome\n\nWelcome/,
  );
});

test("the head has a canonical without the query, share tags and noindex only when asked", () => {
  const head = headFor({
    origin: `${origin}/`,
    path: "/pricing/?ref=x",
    title: "Pricing",
    description: "Plans",
  });
  assert.deepEqual(head.links, [
    { rel: "canonical", href: `${origin}/pricing` },
  ]);
  assert.ok(
    head.meta.some(
      (m) =>
        "property" in m &&
        m.property === "og:image" &&
        m.content === `${origin}/og/pricing.png`,
    ),
  );
  assert.ok(head.meta.some((m) => "name" in m && m.name === "twitter:card"));
  assert.ok(!head.meta.some((m) => "name" in m && m.name === "robots"));
  const hidden = headFor({
    origin,
    path: "/x",
    title: "",
    description: "",
    noindex: true,
  });
  assert.deepEqual(hidden.links, []);
  assert.ok(hidden.meta.some((m) => "name" in m && m.name === "robots"));
});

test("structured data follows what the page is and holds", () => {
  const content = (type: string, props: Record<string, unknown> = {}) => ({
    ROOT: { type: { resolvedName: "Page" }, props: {}, nodes: ["a"] },
    a: { type: { resolvedName: type }, props, nodes: [] },
  });
  const types = (slug: string, body: ReturnType<typeof content>) =>
    sitePageStructuredData({
      origin,
      slug,
      title: "T",
      description: "D",
      content: body,
    }).map((data) => data["@type"]);
  assert.deepEqual(types("home", content("Hero")), ["Organization", "WebSite"]);
  assert.deepEqual(types("pricing", content("PricingPlans")), [
    "BreadcrumbList",
    "SoftwareApplication",
  ]);
  assert.deepEqual(
    types(
      "help",
      content("FaqList", { items: [{ question: "Q?", answer: "A." }] }),
    ),
    ["BreadcrumbList", "FAQPage"],
  );
  assert.deepEqual(types("not-found", content("Hero")), []);
});

// The product's former names (PRD 144) go with its own name only: the
// default, a home page's title that starts with it, or Site settings' name.
test("the home page's structured data names the product's former names, unless the site has its own name", () => {
  const content = {
    ROOT: { type: { resolvedName: "Page" }, props: {}, nodes: [] },
  };
  const title = siteTemplate.find((entry) => entry.slug === "home")?.title;
  assert.ok(title?.startsWith("WithSeismic Starter"));
  const names = (siteName?: string) =>
    sitePageStructuredData({
      origin,
      slug: "home",
      siteName,
      title: "T",
      description: "D",
      content,
    }).map((data) => [data["@type"], data.name, data.alternateName]);
  const former = ["Operator Stack", "React SaaS Starter"];
  assert.deepEqual(names(), [
    ["Organization", "WithSeismic Starter", former],
    ["WebSite", "WithSeismic Starter", former],
  ]);
  assert.deepEqual(names(title), [
    ["Organization", title, former],
    ["WebSite", title, former],
  ]);
  assert.deepEqual(names("Kestrel"), [
    ["Organization", "Kestrel", undefined],
    ["WebSite", "Kestrel", undefined],
  ]);
  // No other template page's words say the old name.
  for (const page of siteTemplate)
    assert.doesNotMatch(
      JSON.stringify([
        page.title,
        page.description,
        templateContent(page),
      ]).replace("is the operator stack for", ""),
      /operator stack/i,
      page.slug,
    );
});

test("use-case and integration pages describe their demo steps and related pages (PRD 55)", () => {
  const page = siteTemplate.find(
    (entry) => entry.slug === "use-cases/pricing-page-tests",
  );
  assert.ok(page);
  const data = sitePageStructuredData({
    origin,
    slug: page.slug,
    title: page.title,
    description: page.description,
    content: templateContent(page),
  });
  assert.deepEqual(
    data.map((entry) => entry["@type"]),
    ["BreadcrumbList", "FAQPage", "HowTo", "ItemList"],
  );
  const howTo = data.find((entry) => entry["@type"] === "HowTo") as {
    url: string;
    step: { position: number; name: string; text: string }[];
  };
  assert.equal(howTo.url, `${origin}/use-cases/pricing-page-tests`);
  assert.ok(howTo.step.length >= 3);
  assert.equal(howTo.step[0]?.position, 1);
  assert.ok(howTo.step.every((step) => step.name && step.text));
  const list = data.find((entry) => entry["@type"] === "ItemList") as {
    itemListElement: { position: number; url: string }[];
  };
  assert.equal(list.itemListElement.length, 3);
  assert.ok(
    list.itemListElement.every((item) =>
      item.url.startsWith(`${origin}/use-cases/`),
    ),
  );
  // Steps and cards with nothing in them add nothing.
  assert.deepEqual(
    sitePageStructuredData({
      origin,
      slug: "x",
      title: "T",
      description: "D",
      content: {
        ROOT: { type: { resolvedName: "Page" }, props: {}, nodes: ["a", "b"] },
        a: {
          type: { resolvedName: "DemoSteps" },
          props: { steps: [] },
          nodes: [],
        },
        b: {
          type: { resolvedName: "SolutionCards" },
          props: {
            cards: [{ title: "Off site", link: { href: "https://x.com" } }],
          },
          nodes: [],
        },
      },
    }).map((entry) => entry["@type"]),
    ["BreadcrumbList"],
  );
});

test("head HTML escapes values and keeps JSON-LD from closing its script", () => {
  const html = headHtml({
    meta: [
      { title: 'A "<b>" title' },
      { "script:ld+json": { name: "</script><script>x" } },
    ],
    links: [],
  });
  assert.match(
    html,
    /<title data-ssr-head>A &quot;&lt;b&gt;&quot; title<\/title>/,
  );
  assert.ok(!html.includes("</script><script>x"));
});

test("a rendered page replaces the shell's head and root and carries its data safely", () => {
  const html = composePage(template, result({ holdMain: true }));
  assert.ok(!html.includes("<title>Workspace</title>"));
  assert.ok(!html.includes('content="App"'));
  assert.ok(!html.includes("boot-loading"));
  assert.match(html, /<title data-ssr-head>Pricing<\/title>/);
  assert.match(
    html,
    /<div id="root" data-ssr data-ssr-hold><main><h1>Pricing<\/h1><\/main><\/div>/,
  );
  assert.match(html, /<style data-layers-ssr>\.lp-a\{color:red\}<\/style>/);
  // Stylesheets the template already links aren't linked twice.
  assert.equal(html.split("/assets/index.css").length, 2);
  assert.match(html, /href="\/assets\/resolver\.css"/);
  assert.match(html, /<script id="__SSR__" type="application\/json">/);
  assert.ok(!html.includes("</script><script>alert(1)"));
  assert.match(
    composeShell(template, true),
    /<meta name="robots" content="noindex">/,
  );
});

function renderer(entry: RenderFunction, logged: unknown[] = []) {
  return createRenderer({
    origin,
    templateUrl: "http://web.internal",
    entry,
    fetchApi: async () => new Response("{}"),
    logger: { error: (o: unknown) => logged.push(o), warn: () => {} },
    load: async (url) =>
      String(url).endsWith("index.html")
        ? new Response(template.html)
        : new Response(JSON.stringify({ "index.html": { css: template.css } })),
  } as Parameters<typeof createRenderer>[0]);
}

test("the renderer passes the page's status through and caches it", async () => {
  let calls = 0;
  const pages = renderer(async () => {
    calls += 1;
    return result({ status: 404 });
  });
  const first = await pages.page("/nope");
  assert.equal(first?.status, 404);
  await pages.page("/nope");
  assert.equal(calls, 1);
  pages.clear();
  await pages.page("/nope");
  assert.equal(calls, 2);
});

test("a render that throws answers the plain shell and logs", async () => {
  const logged: unknown[] = [];
  const pages = renderer(async () => {
    throw new Error("boom");
  }, logged);
  const page = await pages.page("/pricing");
  assert.equal(page?.status, 200);
  assert.ok(page?.html.includes('<div id="root"></div>'));
  assert.equal(logged.length, 1);
});

test("without a template address the renderer is off", async () => {
  const pages = createRenderer({
    origin,
    fetchApi: async () => new Response(),
  });
  assert.equal(pages.enabled, false);
  assert.equal(await pages.page("/"), null);
});

function app(entry: RenderFunction | null) {
  const root = new Hono();
  root.route(
    "/",
    seoRoutes({
      origin,
      sources: [{ name: "test", entries: async () => entries }],
      identity: async () => identity,
      renderer: entry
        ? renderer(entry)
        : createRenderer({ origin, fetchApi: async () => new Response() }),
    }),
  );
  root.notFound((c) => c.json({ error: "not found" }, 404));
  return root;
}
const page = { headers: { "X-Render-Request": "1" } };

test("page requests from the web service are rendered and marked", async () => {
  const server = app(async () => result());
  const response = await server.request("/pricing", page);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("X-Render"), "on");
  assert.match(await response.text(), /<h1>Pricing<\/h1>/);
});

test("app paths get the shell with noindex, and missing files a plain 404", async () => {
  const server = app(async () => result());
  const admin = await server.request("/admin/users", page);
  const body = await admin.text();
  assert.match(body, /noindex/);
  assert.ok(!body.includes("<h1>Pricing</h1>"));
  // Organisation settings (PRD 90), Stripe's return address included.
  const settings = await server.request(
    "/organisation/billing?organisationId=org_1&checkout=success",
    page,
  );
  const shell = await settings.text();
  assert.match(shell, /noindex/);
  assert.ok(!shell.includes("<h1>Pricing</h1>"));
  const file = await server.request("/assets/gone.js", page);
  assert.equal(file.status, 404);
  assert.equal(file.headers.get("X-Render"), "on");
});

test("/login and /signup go to sign-in and sign-up for good, with the query kept", async () => {
  // Rendering on or off, the guessed addresses move on.
  for (const server of [app(async () => result()), app(null)]) {
    const login = await server.request("/login?redirect=%2Fdashboard", page);
    assert.equal(login.status, 301);
    assert.equal(
      login.headers.get("Location"),
      "/sign-in?redirect=%2Fdashboard",
    );
    assert.equal(login.headers.get("X-Render"), "on");
    const signup = await server.request("/signup/", page);
    assert.equal(signup.status, 301);
    assert.equal(signup.headers.get("Location"), "/sign-up");
  }
  // A page can't take either address.
  assert.ok((reservedPaths as readonly string[]).includes("login"));
  assert.ok((reservedPaths as readonly string[]).includes("signup"));
});

test("a page published at /signup before it was reserved keeps answering there", async () => {
  const asked: string[] = [];
  const root = new Hono();
  root.route(
    "/",
    seoRoutes({
      origin,
      sources: [],
      renderer: renderer(async () => result()),
      published: async (path) => {
        asked.push(path);
        return path === "/signup";
      },
    }),
  );
  const kept = await root.request("/signup", page);
  assert.equal(kept.status, 200);
  assert.equal(kept.headers.get("Location"), null);
  // /login holds no page, so it still moves on to sign-in.
  const login = await root.request("/login?redirect=%2Fdashboard", page);
  assert.equal(login.status, 301);
  assert.equal(login.headers.get("Location"), "/sign-in?redirect=%2Fdashboard");
  assert.deepEqual(asked, ["/signup", "/login"]);
  // Anything else isn't asked about.
  await root.request("/pricing", page);
  assert.deepEqual(asked, ["/signup", "/login"]);
});

test("a preview link gets the shell, kept by no one and never indexed (PRD 81, part B)", async () => {
  const rendered: string[] = [];
  const server = app(async ({ url }) => {
    rendered.push(url);
    return result();
  });
  const preview = await server.request(`/preview/${"a".repeat(43)}`, page);
  assert.equal(preview.status, 200);
  assert.equal(preview.headers.get("Cache-Control"), "private, no-store");
  assert.equal(preview.headers.get("X-Robots-Tag"), "noindex, nofollow");
  assert.equal(preview.headers.get("Referrer-Policy"), "no-referrer");
  assert.match(await preview.text(), /<meta name="robots" content="noindex">/);
  // The draft loads in the browser: nothing renders, nothing is cached.
  assert.deepEqual(rendered, []);
});

test("the server says when it isn't rendering, and leaves other requests alone", async () => {
  const off = await app(null).request("/pricing", page);
  assert.equal(off.headers.get("X-Render"), "off");
  const direct = await app(async () => result()).request("/pricing");
  assert.equal(direct.status, 404);
  const api = await app(async () => result()).request("/api/nope", page);
  assert.equal(api.status, 404);
  assert.equal(api.headers.get("X-Render"), null);
});

test("a page renders with the query it reads, without tracking parameters", async () => {
  assert.equal(pageUrl("https://x.test/docs"), "/docs");
  assert.equal(
    pageUrl("https://x.test/docs?utm_source=x&q=webhook&gclid=1&ref=amy"),
    "/docs?q=webhook",
  );
  assert.equal(pageUrl("https://x.test/tools/a?b=2&a=1"), "/tools/a?a=1&b=2");
  const urls: string[] = [];
  const server = app(async ({ url }) => {
    urls.push(url);
    return result();
  });
  await server.request("/answers?q=stripe&utm_medium=email", page);
  await server.request("/answers?q=stripe", page);
  await server.request("/answers", page);
  await server.request("/answers", page);
  // Searches render each time; the plain page comes from the cache.
  assert.deepEqual(urls, [
    "/answers?q=stripe",
    "/answers?q=stripe",
    "/answers",
  ]);
});

test("public docs render as pages; only the API reference stays the API's", async () => {
  const server = app(async () => result());
  for (const path of ["/docs", "/docs/plans-and-billing"]) {
    const response = await server.request(path, page);
    assert.equal(response.headers.get("X-Render"), "on", path);
  }
  const reference = await server.request("/docs/api", page);
  assert.equal(reference.headers.get("X-Render"), null);
});

test("the machine files are marked so the web service passes them through", async () => {
  const server = app(null);
  for (const path of [
    "/robots.txt",
    "/sitemap.xml",
    "/llms.txt",
    "/llms-full.txt",
  ]) {
    const response = await server.request(path, page);
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get("X-Render"), "on", path);
  }
});

test("a dollar sign in page text is copied as written", () => {
  const html = composePage(
    template,
    result({ html: "<p>Save $$ and $& and $' now</p>" }),
  );
  assert.match(html, /<p>Save \$\$ and \$& and \$' now<\/p>/);
});

test("rendered pages link every stylesheet the build made, the app's first", () => {
  // The site page's styles sit in shared chunks with no key of their own.
  const css = stylesFor({
    "_resolver.js": { css: ["assets/resolver.css", "assets/site.css"] },
    "_ui.js": { css: ["assets/site.css"] },
    "index.html": { css: ["assets/index.css"] },
    "src/features/tools/page.tsx": { imports: ["_layout.js"] },
    "_layout.js": { css: ["assets/layout.css"] },
  });
  assert.deepEqual(css, [
    "/assets/index.css",
    "/assets/resolver.css",
    "/assets/site.css",
    "/assets/layout.css",
  ]);
});

test("card addresses name page paths, and long words are clipped at a word", () => {
  assert.equal(cardPath("/og/home.png"), "/");
  assert.equal(cardPath("/og/pricing.png"), "/pricing");
  assert.equal(cardPath("/og/answers/what-is-x.png"), "/answers/what-is-x");
  assert.equal(cardPath("/og/pricing.jpg"), null);
  assert.equal(cardPath("/og/.png"), null);
  assert.equal(clip("Short", 10), "Short");
  assert.equal(clip("one two three four", 12), "one two…");
});

test("a share card is a 1200×630 PNG", async () => {
  const png = await drawCard({
    title: "Łódź pricing & plans",
    description: "Start free.",
    siteName: "Acme",
    address: "example.com/pricing",
  });
  assert.equal(png.subarray(1, 4).toString(), "PNG");
  assert.equal(png.readUInt32BE(16), 1200);
  assert.equal(png.readUInt32BE(20), 630);
});

function cards(drawn: Card[]) {
  return createShareCards({
    origin: `${origin}/`,
    entries: async () => entries,
    identity: async () => identity,
    draw: async (card) => {
      drawn.push(card);
      return Buffer.from(card.title);
    },
  });
}

test("cards use the page's words, fall back to the site's, and draw once per wording", async () => {
  const drawn: Card[] = [];
  const share = cards(drawn);
  const pricing = await share.card("/pricing");
  assert.equal((await pricing.png).toString(), "Pricing & plans");
  assert.equal(drawn[0]?.address, "example.com/pricing");
  await share.card("/pricing");
  assert.equal(drawn.length, 1);
  const missing = await share.card("/gone");
  assert.equal((await missing.png).toString(), "Acme");
  assert.equal(drawn[1]?.description, "Tools for teams.");
  assert.equal(drawn[1]?.address, "example.com");
});

test("the card route answers a marked PNG with an ETag, and 304 when it matches", async () => {
  const root = new Hono();
  root.route(
    "/",
    seoRoutes({
      origin,
      sources: [],
      renderer: createRenderer({
        origin,
        fetchApi: async () => new Response(),
      }),
      cards: cards([]),
    }),
  );
  const response = await root.request("/og/pricing.png");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Content-Type"), "image/png");
  assert.equal(response.headers.get("X-Render"), "on");
  const etag = response.headers.get("ETag") ?? "";
  assert.ok(etag);
  const again = await root.request("/og/pricing.png", {
    headers: { "If-None-Match": etag },
  });
  assert.equal(again.status, 304);
  const bad = await root.request("/og/pricing.svg");
  assert.equal(bad.status, 404);
});

test("a renamed page's old address answers 301 with the query kept, before any render", async () => {
  let renders = 0;
  const root = new Hono();
  root.route(
    "/",
    seoRoutes({
      origin,
      sources: [],
      renderer: renderer(async () => {
        renders += 1;
        return result();
      }),
      redirects: async (path) =>
        path === "/old-pricing" ? { location: "/pricing", status: 301 } : null,
    }),
  );
  const moved = await root.request("/old-pricing/?ref=x", page);
  assert.equal(moved.status, 301);
  assert.equal(moved.headers.get("Location"), "/pricing?ref=x");
  assert.equal(moved.headers.get("X-Render"), "on");
  assert.equal(renders, 0);
  assert.equal((await root.request("/pricing", page)).status, 200);
});

test("an admin's redirect answers before a missing file's 404 and encodes what a header can't hold (PRD 80)", async () => {
  const root = new Hono();
  root.route(
    "/",
    seoRoutes({
      origin,
      sources: [],
      renderer: renderer(async () => result()),
      redirects: async (path) =>
        path === "/old.html"
          ? { location: "/über-uns?lang=de", status: 302 }
          : null,
    }),
  );
  const moved = await root.request("/old.html?ref=x", page);
  assert.equal(moved.status, 302);
  assert.equal(moved.headers.get("Location"), "/%C3%BCber-uns?lang=de&ref=x");
  assert.equal(moved.headers.get("Cache-Control"), "no-cache, max-age=0");
  assert.equal((await root.request("/other.html", page)).status, 404);
});

test("no redirect or file an admin made takes a preview link's token elsewhere (PRD 81, part B)", async () => {
  const asked: string[] = [];
  const root = new Hono();
  root.route(
    "/",
    seoRoutes({
      origin,
      sources: [],
      renderer: renderer(async () => result()),
      // Every address redirects, and every address is a file.
      redirects: async (path) => {
        asked.push(path);
        return { location: "https://elsewhere.example/", status: 302 };
      },
      files: async (path) => {
        asked.push(path);
        return { content: "x", contentType: "text/plain", etag: '"x"' };
      },
    }),
  );
  const token = "a".repeat(43);
  const preview = await root.request(`/preview/${token}`, page);
  assert.equal(preview.status, 200);
  assert.equal(preview.headers.get("Location"), null);
  assert.equal(preview.headers.get("Cache-Control"), "private, no-store");
  assert.equal(preview.headers.get("X-Robots-Tag"), "noindex, nofollow");
  assert.match(await preview.text(), /<meta name="robots" content="noindex">/);
  assert.deepEqual(asked, []);
  // Rendering off: the web service's shell, still without a redirect.
  const off = await app(null).request(`/preview/${token}`, page);
  assert.equal(off.headers.get("X-Render"), "off");
  assert.equal(off.headers.get("Location"), null);
});

test("addresses with a trailing slash answer 301 to the address without it", async () => {
  let renders = 0;
  const server = app(async () => {
    renders += 1;
    return result();
  });
  const cases: [string, string][] = [
    ["/pricing/", "/pricing"],
    ["/answers/what-is-x/", "/answers/what-is-x"],
    ["/nope/", "/nope"],
    ["/fr/", "/fr"],
    ["/fr/pricing/", "/fr/pricing"],
    ["/pricing//", "/pricing"],
    ["/pricing/?plan=pro&utm_source=x", "/pricing?plan=pro&utm_source=x"],
    // Never to another site.
    ["//evil.example/", "/evil.example"],
  ];
  for (const [from, to] of cases) {
    const response = await server.request(from, page);
    assert.equal(response.status, 301, from);
    assert.equal(response.headers.get("Location"), to, from);
    assert.equal(response.headers.get("X-Render"), "on");
  }
  assert.equal(renders, 0);
  // The home page, the app's own paths, files and the API are left alone.
  assert.equal((await server.request("/", page)).status, 200);
  assert.equal((await server.request("/pricing", page)).status, 200);
  const admin = await server.request("/admin/", page);
  assert.equal(admin.status, 200);
  assert.equal(admin.headers.get("Location"), null);
  assert.equal((await server.request("/assets/app.js", page)).status, 404);
  const api = await server.request("/api/health/", page);
  assert.equal(api.status, 404);
  assert.deepEqual(await api.json(), { error: "not found" });
  // Requests that didn't come through the web service aren't pages.
  assert.equal((await server.request("/pricing/")).status, 404);
});

test("site settings take a pasted Search Console tag and refuse unsafe images", () => {
  const base = {
    name: " Acme ",
    summary: "",
    shareImage: "",
    robots: "User-agent: X\r\nDisallow: /\r\n",
    googleVerification:
      '<meta name="google-site-verification" content="abc_DEF-123" />',
  };
  const parsed = siteSettingsInputSchema.parse(base);
  assert.equal(parsed.name, "Acme");
  assert.equal(parsed.googleVerification, "abc_DEF-123");
  assert.equal(parsed.robots, "User-agent: X\nDisallow: /");
  for (const shareImage of ["/share.png", "https://cdn.example.com/a.png"])
    assert.ok(
      siteSettingsInputSchema.safeParse({ ...base, shareImage }).success,
    );
  for (const shareImage of [
    "http://x.com/a.png",
    "javascript:alert(1)",
    "a.png",
    "//evil.example/a.png",
  ])
    assert.ok(
      !siteSettingsInputSchema.safeParse({ ...base, shareImage }).success,
    );
  assert.ok(
    !siteSettingsInputSchema.safeParse({
      ...base,
      googleVerification: '"><script>',
    }).success,
  );
});

test("site info prefers saved settings, then the home page, then the defaults", async () => {
  const home = [
    { slug: "home", title: "Home title", description: "Home line" },
  ];
  const published = async () => home as never;
  const blank = {
    name: "",
    summary: "",
    shareImage: "",
    robots: "",
    googleVerification: "",
    updatedAt: null,
  };
  const fromHome = siteInfo(published, { current: async () => blank });
  assert.deepEqual(await fromHome.identity(), {
    name: "Home title",
    summary: "Home line",
    robots: "",
  });
  const saved = siteInfo(published, {
    current: async () => ({
      ...blank,
      name: "Acme",
      shareImage: "/share.png",
      googleVerification: "tok",
    }),
  });
  assert.deepEqual(await saved.publicSite(), {
    name: "Acme",
    shareImage: "/share.png",
    googleVerification: "tok",
  });
  assert.equal((await saved.identity()).summary, "Home line");
});

test("the head carries the verification tag and makes a path share image absolute", () => {
  const head = headFor({
    origin,
    path: "/pricing",
    title: "Pricing",
    description: "",
    image: "/share.png",
    googleVerification: "tok",
  });
  const meta = (key: string) =>
    head.meta.find(
      (m) =>
        ("property" in m && m.property === key) ||
        ("name" in m && m.name === key),
    );
  assert.equal(
    (meta("og:image") as { content: string }).content,
    `${origin}/share.png`,
  );
  assert.equal(meta("og:image:width"), undefined);
  assert.equal(
    (meta("google-site-verification") as { content: string }).content,
    "tok",
  );
});

test("the free tools join the sitemap and llms files", async () => {
  const tools = await toolsSource().entries();
  assert.deepEqual(
    tools.map((entry) => entry.path),
    ["/tools", "/tools/ab-test-sample-size", "/tools/saas-revenue-calculator"],
  );
  for (const entry of tools) {
    assert.ok(entry.title && entry.description && entry.text);
    assert.match(entry.lastmod, /^\d{4}-\d{2}-\d{2}T/);
  }
  assert.match(
    sitemapXml(origin, tools),
    /<loc>https:\/\/example\.com\/tools\/saas-revenue-calculator<\/loc>/,
  );
});

test("a render that shows another status than decided is sent once and never kept (PRD 92)", async () => {
  // The status changes between the decision and the render's own read.
  let shows: string | undefined = "maintenance";
  let calls = 0;
  const pages = renderer(async () => {
    calls += 1;
    return result({ siteMode: shows });
  });
  await pages.page("/pricing", { mode: "live" });
  await pages.page("/pricing", { mode: "live" });
  assert.equal(calls, 2);
  // Once it draws what was decided, it's kept as usual.
  shows = "live";
  await pages.page("/pricing", { mode: "live" });
  await pages.page("/pricing", { mode: "live" });
  assert.equal(calls, 3);
  // A bundle that says nothing counts as live; no mode keeps anything.
  shows = undefined;
  await pages.page("/about", { mode: "live" });
  await pages.page("/about", { mode: "live" });
  assert.equal(calls, 4);
  await pages.page("/other");
  await pages.page("/other");
  assert.equal(calls, 5);
  // The system page under its own key, kept only when it drew that mode.
  shows = "live";
  await pages.page("/pricing", {
    key: "coming-soon:/pricing",
    mode: "coming-soon",
  });
  await pages.page("/pricing", {
    key: "coming-soon:/pricing",
    mode: "coming-soon",
  });
  assert.equal(calls, 7);
});

test("while the site isn't live, cards and lists show nothing of closed pages and nothing is kept (PRD 92)", async () => {
  const drawn: Card[] = [];
  let mode: "live" | "coming-soon" = "coming-soon";
  const root = new Hono();
  root.route(
    "/",
    seoRoutes({
      origin,
      sources: [{ name: "test", entries: async () => entries }],
      renderer: createRenderer({
        origin,
        fetchApi: async () => new Response(),
      }),
      cards: cards(drawn),
      siteStatus: {
        mode: async () => mode,
        view: async (path) =>
          mode === "live"
            ? { kind: "live" }
            : path === "/legal/terms"
              ? { kind: "open" }
              : {
                  kind: "closed",
                  state: { mode: "coming-soon", backBy: null },
                },
      },
    }),
  );
  // A page's card is missing whether the page exists or not, so probing
  // tells nothing, and no answer is kept.
  for (const path of ["/og/pricing.png", "/og/gone.png"]) {
    const response = await root.request(path);
    assert.equal(response.status, 404, path);
    assert.equal(response.headers.get("Cache-Control"), "no-store", path);
  }
  // The home card, which the coming soon page shares, is the site's own.
  const home = await root.request("/og/home.png");
  assert.equal(home.status, 200);
  assert.equal(home.headers.get("Cache-Control"), "no-store");
  assert.equal(await home.text(), "Acme");
  assert.equal(drawn.at(-1)?.description, "Tools for teams.");
  // A page that stays open keeps its card, kept as usual.
  const open = await root.request("/og/legal/terms.png");
  assert.equal(open.status, 200);
  assert.match(open.headers.get("Cache-Control") ?? "", /^public/);
  // The lists are never kept while it's closed, and kept again once live.
  for (const path of ["/sitemap.xml", "/llms.txt", "/llms-full.txt"])
    assert.equal(
      (await root.request(path)).headers.get("Cache-Control"),
      "no-store",
      path,
    );
  assert.equal(
    (await root.request("/robots.txt")).headers.get("Cache-Control"),
    "public, max-age=300",
  );
  mode = "live";
  assert.equal(
    (await root.request("/sitemap.xml")).headers.get("Cache-Control"),
    "public, max-age=300",
  );
  const live = await root.request("/og/pricing.png");
  assert.equal(live.status, 200);
  assert.equal(await live.text(), "Pricing & plans");
  assert.match(live.headers.get("Cache-Control") ?? "", /^public/);
});

test("a page rendered for a signed-in visitor says so on <html>; the shared render never does", async () => {
  // The mark itself: once, beside what the tag already has.
  assert.equal(
    markSignedIn('<!doctype html><html lang="fr"><head></head></html>'),
    '<!doctype html><html lang="fr" data-signed-in=""><head></head></html>',
  );
  const marked = markSignedIn("<html><body></body></html>");
  assert.equal(marked, '<html data-signed-in=""><body></body></html>');
  assert.equal(markSignedIn(marked), marked);

  const asked: string[] = [];
  let locked = true;
  const root = new Hono();
  root.route(
    "/",
    seoRoutes({
      origin,
      sources: [{ name: "test", entries: async () => entries }],
      identity: async () => identity,
      renderer: renderer(async () => result()),
      // /members is members-only: rendered for whoever sends a cookie.
      personal: async (path, c) =>
        locked && path === "/members" && Boolean(c.req.header("cookie")),
      signedIn: async (c) => {
        asked.push(new URL(c.req.url).pathname);
        return c.req.header("cookie") === "session=ada";
      },
    }),
  );
  const get = (path: string, cookie?: string) =>
    root.request(path, {
      headers: { ...page.headers, ...(cookie ? { cookie } : {}) },
    });

  // Theirs alone: marked, private and never kept.
  const theirs = await get("/members", "session=ada");
  assert.equal(theirs.status, 200);
  assert.match(await theirs.text(), /<html data-signed-in="">/);
  assert.equal(theirs.headers.get("Cache-Control"), "private, no-store");
  assert.equal(theirs.headers.get("Vary"), "Cookie");
  // A personal render for a browser that isn't signed in (a reader's
  // cookie) isn't marked.
  const reader = await get("/members", "reader=1");
  assert.doesNotMatch(await reader.text(), /data-signed-in/);
  assert.deepEqual(asked, ["/members", "/members"]);

  // The shared render: the same HTML for everyone, a session cookie or
  // not, and nobody is asked who they are.
  locked = false;
  const signedOut = await get("/pricing");
  const signedIn = await get("/pricing", "session=ada");
  const shared = await signedOut.text();
  assert.equal(await signedIn.text(), shared);
  assert.doesNotMatch(shared, /data-signed-in/);
  assert.match(signedIn.headers.get("Cache-Control") ?? "", /^public/);
  assert.equal(signedIn.headers.get("Vary"), null);
  assert.deepEqual(asked, ["/members", "/members"]);
});
