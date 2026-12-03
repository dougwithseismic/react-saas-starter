/*
 * Hydration (PRD 50). Each site template page is rendered with the real
 * server entry (loaded through Vite's SSR loader, so no build is needed),
 * written into the dev index.html the way the server's renderer does, and
 * served to the browser. The browser must hydrate it: keep the server's
 * elements and log no hydration error.
 */
import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "@playwright/test";
import {
  type Changelog,
  checkoutPreviewLabel,
  countdownStart,
  headHtml,
  isStorePageSlug,
  lockedPageNode,
  overlaySettingsOf,
  overlayStarterContent,
  overlayStarterSettings,
  type PageComponentName,
  type ProductList,
  type PublicPage,
  type PublicProduct,
  type SiteOverlay,
  type SitePage,
  type SitePaywall,
  type SiteStore,
  showcaseForms,
  showcaseOverlayIds,
  siteTemplate,
  starterPageContent,
  storePageSlugs,
  type TermPlanNode,
  templateContent,
} from "@repo/contracts";
import react from "@vitejs/plugin-react";
import { createServer, type ViteDevServer } from "vite";
import type { RenderResult } from "../../src/entry-server";
import {
  answerWithTerm,
  glossaryIndex,
  glossaryTermPage,
  mentionedIn,
} from "./glossary-fixtures";

type Render = (input: {
  url: string;
  origin: string;
  fetch: (path: string) => Promise<Response>;
}) => Promise<RenderResult>;

const webRoot = fileURLToPath(new URL("../..", import.meta.url));
const now = "2026-11-01T00:00:00.000Z";
// Today's entry, so the nav's "New" marker is due for a first-time visitor.
const today = new Date().toISOString().slice(0, 10);
const changelog: Changelog = {
  days: [
    {
      date: today,
      entries: [
        {
          title: "Something new",
          kind: "New",
          points: ["It works."],
          tryIt: null,
        },
      ],
    },
  ],
};
let vite: ViteDevServer;
let render: Render;

test.beforeAll(async () => {
  test.setTimeout(120_000);
  // Not the app's config: its `ssr.noExternal: true` (for the server
  // bundle) would inline React's CommonJS, which the dev loader can't run.
  vite = await createServer({
    configFile: false,
    root: webRoot,
    plugins: [react()],
    logLevel: "error",
    appType: "custom",
    server: { middlewareMode: true, hmr: false, ws: false },
  });
  ({ render } = (await vite.ssrLoadModule("/src/entry-server.tsx")) as {
    render: Render;
  });
});
test.afterAll(async () => {
  await vite?.close();
});

// Embeds and interactive primitives (PRD 79), which no template page uses.
function embedsPage(): PublicPage {
  const content = starterPageContent("Embeds");
  const add = (
    id: string,
    name: PageComponentName,
    props: Record<string, unknown>,
    parent: string,
  ) => {
    content[id] = {
      type: { resolvedName: name },
      isCanvas:
        name !== "Text" &&
        name !== "Image" &&
        name !== "Countdown" &&
        !name.endsWith("Embed"),
      props,
      displayName: name,
      custom: {},
      hidden: false,
      nodes: [],
      linkedNodes: {},
      parent,
    };
    content[parent]?.nodes.push(id);
  };
  add("video", "VideoEmbed", { url: "https://youtu.be/dQw4w9WgXcQ" }, "hero");
  add("html", "HtmlEmbed", { html: "<p>Hello</p>", fit: true }, "hero");
  for (const name of ["Tabs", "Accordion", "Slideshow"] as const) {
    add(name, name, { autoplay: true, perView: 2 }, "hero");
    for (const at of [0, 1, 2]) {
      add(`${name}${at}`, "Item", { label: `${name} ${at}` }, name);
      add(`${name}${at}-text`, "Text", { text: `Body ${at}` }, `${name}${at}`);
    }
  }
  add("photo", "Image", { src: "/site/desk.webp", lightbox: true }, "hero");
  // Countdowns (PRD 95): one ticking, one over, drawn by the browser's clock.
  const countdown = {
    zone: "Europe/London",
    align: "center",
    endedText: "Over",
  };
  add(
    "countdown",
    "Countdown",
    {
      ...countdown,
      at: countdownStart(Date.now(), "Europe/London"),
      style: "tiles",
      ending: "text",
    },
    "hero",
  );
  add(
    "countdown-over",
    "Countdown",
    { ...countdown, at: "2026-01-05T09:00", style: "line", ending: "text" },
    "hero",
  );
  return {
    slug: "embeds",
    title: "Embeds",
    description: "",
    content,
    publishedAt: now,
  };
}

// Hover and pressed states and scroll effects (PRD 79, part B): all CSS, in
// the head under the class names the browser computes too.
function statesPage(): PublicPage {
  const content = starterPageContent("States");
  const hero = content.hero as NonNullable<(typeof content)["hero"]>;
  const cta = content.cta as NonNullable<(typeof content)["cta"]>;
  cta.props.style = {
    hover: { background: "var(--primary)", scale: 1.04 },
    pressed: { scale: 0.97 },
    transition: { duration: 0.25, easing: "spring" },
    scroll: { type: "transform", from: { y: 60, opacity: 0 } },
  };
  hero.props.style = {
    ...(hero.props.style as object),
    scroll: { type: "parallax", speed: 0.8 },
  };
  return {
    slug: "states",
    title: "States",
    description: "",
    content,
    publishedAt: now,
  };
}

// Members-only content (PRD 94), as a visitor without access gets it: a
// sealed Locked block with its paywall in place, and a page locked as a
// whole with its paywall over the page. A member gets their own render,
// made with their cookie: the locked part open, and signed in.
function paywall(
  id: string,
  starter: "paywall-keep-reading" | "paywall-members",
): SitePaywall {
  const settings = overlayStarterSettings(starter);
  return {
    id,
    name: id,
    title: id,
    settings,
    content: overlayStarterContent(starter, { settings }),
  };
}
const lockedPages = {
  members: {
    lock: "block",
    paywall: paywall("page_pw_in", "paywall-keep-reading"),
  },
  "members-only": {
    lock: "page",
    paywall: paywall("page_pw_over", "paywall-members"),
  },
} as const;
function lockedPage(slug: keyof typeof lockedPages, open = false): PublicPage {
  const { lock, paywall: shown } = lockedPages[slug];
  const content = starterPageContent("For members");
  const id = lock === "page" ? lockedPageNode : "box";
  if (open) {
    const part = {
      type: { resolvedName: "Text" as const },
      isCanvas: false,
      props: { text: "The members' part" },
      displayName: "Text",
      custom: {},
      hidden: false,
      nodes: [],
      linkedNodes: {},
      parent: "ROOT",
    };
    if (lock === "page") {
      content.part = part;
      content.ROOT?.nodes.push("part");
    } else {
      content.box = {
        type: { resolvedName: "Locked" },
        isCanvas: true,
        props: { rule: { paid: true }, paywall: null, otherwise: "paywall" },
        displayName: "Locked",
        custom: {},
        hidden: false,
        nodes: ["part"],
        linkedNodes: {},
        parent: "ROOT",
      };
      content.part = { ...part, parent: "box" };
      content.ROOT?.nodes.push("box");
    }
    return {
      slug,
      title: "For members",
      description: "",
      content,
      publishedAt: now,
    };
  }
  content[id] = {
    type: { resolvedName: "Locked" },
    isCanvas: true,
    props: {
      rule: { paid: true },
      paywall: shown.id,
      otherwise: "paywall",
      sealed: true,
      ...(lock === "page" ? { page: true } : {}),
    },
    displayName: "Locked",
    custom: {},
    hidden: false,
    nodes: [],
    linkedNodes: {},
    parent: "ROOT",
  };
  content.ROOT?.nodes.push(id);
  return {
    slug,
    title: "For members",
    description: "",
    content,
    publishedAt: now,
  };
}

const parts = new Set(["site-header", "site-footer"]);
// In-place overlays (PRD 95, 106) and their forms: the launch checklist
// after the guide's article, and Was this helpful? after an answer. The
// server draws them whole with the page, so nothing jumps.
const guideAddress = "/guides/know-your-numbers";
const showcaseForm = (id: string) => {
  const form = showcaseForms.find((entry) => entry.id === id);
  if (!form) throw new Error(`The template has the form ${id}`);
  return form;
};
const checklistForm = showcaseForm("template_form_launch_checklist");
const helpfulForm = showcaseForm("template_form_was_this_helpful");
function showcaseOverlay(id: string, name: string): SiteOverlay {
  const page = siteTemplate.find((entry) => entry.slug === `overlays/${name}`);
  const content = page && templateContent(page);
  const settings = content && overlaySettingsOf(content);
  if (!page || !content || !settings)
    throw new Error(`The template has the overlay ${name}`);
  return { id, name, title: page.title, settings, content, targeted: true };
}
const answered = answerWithTerm("conversion rate");
function published(slug: string, member = false): PublicPage | null {
  if (slug === "embeds") return embedsPage();
  if (slug === "states") return statesPage();
  if (slug in lockedPages)
    return lockedPage(slug as keyof typeof lockedPages, member);
  const page = siteTemplate.find((entry) => entry.slug === slug);
  if (!page) return null;
  const content = templateContent(page);
  // Changelog as a top-level link too, where the nav marks it "New". New
  // props, not a write to them: they're the template's own, so every header
  // drawn later in this worker (in any spec) would gain another link.
  for (const node of Object.values(content))
    if (node.type.resolvedName === "SiteNav")
      node.props = {
        ...node.props,
        links: [
          ...(node.props.links as object[]),
          { label: "Changelog", href: "/changelog" },
        ],
      };
  return {
    slug,
    title: page.title,
    description: page.description,
    content,
    publishedAt: now,
  };
}

// A product and its category (PRD 93). Their prices are drawn on the
// server and again in the browser, which must agree in any language.
const variant = (
  id: string,
  options: string[],
  extra: Partial<PublicProduct["variants"][number]> = {},
): PublicProduct["variants"][number] => ({
  id,
  options,
  sku: `TEE-${id}`,
  price: null,
  compareAtPrice: null,
  image: null,
  available: true,
  inStock: true,
  left: null,
  ...extra,
});
const tee: PublicProduct = {
  id: "p_tee",
  slug: "linen-tee",
  title: "Linen tee",
  description: "Soft **linen**, cut loose.",
  kind: "physical",
  status: "active",
  media: [
    { src: "/site/desk.webp", alt: "The tee on a desk" },
    { src: "/site/lounge.webp", alt: "The tee in a lounge" },
  ],
  price: 123456,
  compareAtPrice: 150000,
  options: [{ name: "Size", values: ["S", "M"] }],
  variants: [
    variant("s", ["S"], { left: 3 }),
    variant("m", ["M"], { price: 2550, inStock: false, left: 0 }),
  ],
  tags: [],
  seoTitle: "",
  seoDescription: "",
  shareImage: "",
  sellWhenOut: false,
  categories: [{ id: "c_tops", slug: "tops", title: "Tops", parent: null }],
  updatedAt: now,
};
const tops: NonNullable<SiteStore["category"]> = {
  id: "c_tops",
  slug: "tops",
  title: "Tops",
  description: "Shirts and tees for every day.",
  image: "",
  parentId: null,
  count: 3,
  seoTitle: "",
  seoDescription: "",
  sort: "manual",
  parent: null,
  children: [],
};
const products: ProductList = {
  currency: "GBP",
  items: [1250, 123456, 99].map((price, index) => ({
    id: `p_${index}`,
    slug: `product-${index}`,
    title: `Product ${index}`,
    images: [{ src: "/site/desk.webp", alt: `Product ${index}` }],
    price,
    maxPrice: index === 1 ? 250000 : null,
    compareAtPrice: index === 0 ? 2000 : null,
    soldOut: index === 2,
    variantId: null,
  })),
  total: 3,
  next: null,
  sort: "manual",
  facets: {
    options: [{ name: "Size", values: ["S", "M"] }],
    price: { min: 99, max: 250000 },
  },
};
const storeAddresses = ["/products/linen-tee", "/shop/tops", "/shop"];
// Without Stripe's keys, with the checkout preview (PRD 104, part B): the
// server says so with the product, so its first HTML has the buttons.
const previewAddress = "/products/preview-tee";
function storePage(address: string): SitePage | null {
  const store: SiteStore | null =
    address === "/products/linen-tee"
      ? {
          kind: "product",
          currency: "GBP",
          pricesIncludeTax: true,
          product: tee,
        }
      : address === previewAddress
        ? {
            kind: "product",
            currency: "GBP",
            pricesIncludeTax: true,
            checkout: false,
            checkoutPreview: true,
            product: { ...tee, slug: "preview-tee" },
          }
        : address === "/shop/tops" || address === "/shop"
          ? {
              kind: "category",
              currency: "GBP",
              pricesIncludeTax: true,
              category: address === "/shop" ? null : tops,
            }
          : null;
  const page =
    store &&
    published(
      store.kind === "product"
        ? storePageSlugs.product
        : storePageSlugs.category,
    );
  if (!store || !page) return null;
  return {
    page,
    header: published("site-header"),
    footer: published("site-footer"),
    experiments: [],
    path: address,
    store,
  };
}

/** What the API answers, to the server render and to the browser alike. */
function answer(path: string, held = false, member = false): Response {
  const url = new URL(path, "http://localhost");
  if (url.pathname === "/api/store/products") return Response.json(products);
  if (url.pathname === "/api/pages") {
    const address = url.searchParams.get("path") ?? "/";
    const shop = storePage(address);
    if (shop) return Response.json(shop);
    const page = published(address === "/" ? "home" : address.slice(1), member);
    if (!page)
      return Response.json({ error: { code: "NOT_FOUND" } }, { status: 404 });
    const locked = lockedPages[page.slug as keyof typeof lockedPages];
    // The glossary terms its text mentions (PRD 96); none while it's locked.
    const terms =
      locked && !member
        ? []
        : mentionedIn({
            pages: [page.content as Record<string, TermPlanNode>],
          });
    const body: SitePage = {
      page,
      header: published("site-header"),
      footer: published("site-footer"),
      experiments: [],
      personalised: held,
      ...(terms.length ? { terms } : {}),
      ...(address === guideAddress
        ? {
            inPlace: [
              showcaseOverlay(
                showcaseOverlayIds.launchChecklist,
                "launch-checklist",
              ),
            ],
          }
        : {}),
      ...(locked && member ? { paywalled: true, signedIn: true } : {}),
      ...(locked && !member
        ? { paywalled: true, signedIn: false, paywalls: [locked.paywall] }
        : {}),
    };
    return Response.json(body);
  }
  const form = [checklistForm, helpfulForm].find(
    (entry) => url.pathname === `/api/forms/${entry.id}`,
  );
  if (form)
    return Response.json({
      id: form.id,
      slug: form.slug,
      status: "live",
      definition: form.definition,
      turnstileSiteKey: null,
    });
  if (url.pathname === "/api/site/in-place")
    return Response.json({
      inPlace:
        url.searchParams.get("path") === `/answers/${answered.slug}`
          ? [showcaseOverlay(showcaseOverlayIds.helpful, "was-this-helpful")]
          : [],
    });
  if (url.pathname === "/api/changelog") return Response.json(changelog);
  // The glossary (PRD 96). Pages come with the terms they mention, so
  // nothing here serves the whole glossary.
  if (url.pathname === "/api/glossary") return Response.json(glossaryIndex);
  if (url.pathname.startsWith("/api/glossary/")) {
    const term = glossaryTermPage(url.pathname.split("/").pop() ?? "");
    if (term) return Response.json(term);
  }
  if (url.pathname === `/api/answers/${answered.slug}`)
    return Response.json(answered.body);
  if (url.pathname === "/api/site/personalise")
    return Response.json({ ruleId: null, content: null });
  if (url.pathname === "/api/auth/get-session")
    return member
      ? Response.json(memberSession)
      : new Response("null", {
          headers: { "Content-Type": "application/json" },
        });
  return Response.json({ error: { code: "NOT_FOUND" } }, { status: 404 });
}

const memberSession = {
  session: {
    id: "session_member",
    userId: "user_member",
    activeOrganizationId: "org_member",
    expiresAt: "2027-01-01T00:00:00.000Z",
    createdAt: now,
    updatedAt: now,
  },
  user: {
    id: "user_member",
    name: "Ada",
    email: "ada@example.com",
    emailVerified: true,
    onboardedAt: now,
    role: "user",
    createdAt: now,
    updatedAt: now,
  },
};

function json(value: unknown) {
  return JSON.stringify(value).replaceAll("<", "\\u003c");
}

/** The page as the server's renderer writes it (see seo/renderer.ts). */
async function serverPage(
  page: Page,
  address: string,
  origin: string,
  held: boolean,
  member: boolean,
) {
  const result = await render({
    url: address,
    origin,
    fetch: async (path) => answer(path, held, member),
  });
  const template = await (await page.request.get("/")).text();
  const root = `<div id="root" data-ssr${result.holdMain ? " data-ssr-hold" : ""}>${result.html}</div>`;
  return template
    .replace(/<title>[\s\S]*?<\/title>/, "")
    .replace(/<meta name="description"[^>]*>/, "")
    .replace(
      "</head>",
      () =>
        `${headHtml(result.head)}${result.css ? `<style data-layers-ssr>${result.css}</style>` : ""}</head>`,
    )
    .replace(/<div id="boot-loading"[^>]*><\/div>/, "")
    .replace('<div id="root"></div>', () => root)
    .replace(
      "</body>",
      () =>
        `<script id="__SSR__" type="application/json">${json(result.state)}</script></body>`,
    );
}

const addresses = siteTemplate
  // The store's system pages (PRD 93) show at products' and categories'
  // addresses, never their own: those are below.
  .filter(
    (page) =>
      !parts.has(page.slug) &&
      page.slug !== "not-found" &&
      !isStorePageSlug(page.slug),
  )
  .map((page) => (page.slug === "home" ? "/" : `/${page.slug}`));

async function expectHydrated(
  page: Page,
  address: string,
  baseURL: string,
  {
    preferences,
    held = false,
    member = false,
  }: { preferences?: object; held?: boolean; member?: boolean } = {},
) {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      /hydrat|didn't match|did not match|server rendered/i.test(message.text())
    )
      problems.push(message.text());
  });
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const response = answer(url.pathname + url.search, held, member);
    await route.fulfill({
      status: response.status,
      contentType: "application/json",
      body: await response.text(),
    });
  });
  if (preferences)
    await page.addInitScript(
      (value) => {
        localStorage.setItem("ui-preferences", value);
      },
      JSON.stringify({ state: preferences, version: 0 }),
    );
  const html = await serverPage(page, address, baseURL, held, member);
  await page.route(
    (url) => url.pathname === address,
    (route) =>
      route.request().resourceType() === "document"
        ? route.fulfill({ contentType: "text/html", body: html })
        : route.fallback(),
  );
  // The server's first element, noted before any script runs. And the
  // errors React reports when hydration finds a difference: it hands them
  // to window.reportError, which Vite's dev client catches before they
  // reach the console.
  await page.addInitScript(() => {
    const seen = window as { ssrFirst?: Element | null; reported?: string[] };
    seen.reported = [];
    window.addEventListener("error", (event) =>
      seen.reported?.push(String(event.message)),
    );
    document.addEventListener("readystatechange", () => {
      if (document.readyState === "interactive")
        seen.ssrFirst =
          document.getElementById("main-content") ??
          document.querySelector("#root main");
    });
  });
  await page.goto(address);
  // The app has drawn once it removes the server's marker; blocks loaded
  // on demand hydrate once their code arrives, so wait for that too.
  await expect(page.locator("#root")).not.toHaveAttribute("data-ssr", "");
  await page.waitForLoadState("networkidle");
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(resolve)),
  );
  const reported = await page.evaluate(
    () => (window as { reported?: string[] }).reported ?? [],
  );
  problems.push(
    ...reported.filter((message) =>
      /hydrat|didn't match|did not match|server rendered/i.test(message),
    ),
  );
  expect(problems).toEqual([]);
  expect(
    await page.evaluate(
      () =>
        (window as { ssrFirst?: Element | null }).ssrFirst?.isConnected ?? null,
    ),
  ).toBe(!held);
}

for (const address of [
  ...addresses,
  "/embeds",
  "/states",
  "/members",
  "/members-only",
])
  test(`${address} hydrates the server's HTML`, ({ page, baseURL }) =>
    expectHydrated(page, address, baseURL as string));

// A store page draws its prices in the store's one locale on the server
// and in the browser, so a browser set to German hydrates them too.
for (const address of storeAddresses)
  test(`${address} hydrates the server's HTML`, ({ page, baseURL }) =>
    expectHydrated(page, address, baseURL as string));
test(`${previewAddress} hydrates the checkout preview's buttons`, async ({
  page,
  baseURL,
}) => {
  const server = await render({
    url: previewAddress,
    origin: baseURL as string,
    fetch: async (path) => answer(path),
  });
  for (const text of ["Add to cart", "Buy now", "Preview: payments"])
    expect(server.html).toContain(text);
  await expectHydrated(page, previewAddress, baseURL as string);
  await expect(page.getByRole("button", { name: "Add to cart" })).toBeVisible();
  await expect(page.getByText(checkoutPreviewLabel)).toBeVisible();
});
test.describe("in a browser set to German", () => {
  test.use({ locale: "de-DE" });
  for (const address of storeAddresses)
    test(`${address} hydrates the server's HTML`, async ({ page, baseURL }) => {
      await expectHydrated(page, address, baseURL as string);
      expect(await page.evaluate(() => navigator.language)).toBe("de-DE");
      await expect(page.locator("main")).toContainText("£1,234.56");
    });
});
// A member's own render of a members-only page hydrates as it came.
for (const address of ["/members", "/members-only"])
  test(`${address} hydrates a member's own render`, async ({
    page,
    baseURL,
  }) => {
    await expectHydrated(page, address, baseURL as string, { member: true });
    await expect(page.getByText("The members' part")).toBeVisible();
    await expect(page.locator(".site-locked")).toHaveCount(0);
  });
// The glossary's pages, and an answer whose mentions link to terms: the
// server and the browser link the same mentions.
for (const [address, links] of [
  ["/glossary", false],
  ["/glossary/churn-rate", true],
  [`/answers/${answered.slug}`, true],
] as const)
  test(`${address} hydrates the server's HTML`, async ({ page, baseURL }) => {
    await expectHydrated(page, address, baseURL as string);
    if (links)
      await expect(page.locator("main a.term-link").first()).toBeVisible();
  });

// Preferences only the browser knows (a theme, the changelog already read)
// must not change what hydration draws.
for (const address of ["/", "/changelog"])
  test(`${address} hydrates for a returning visitor`, ({ page, baseURL }) =>
    expectHydrated(page, address, baseURL as string, {
      preferences: { theme: "dark", changelogSeen: today },
    }));

// A page that waits for the visitor's audience or variant differs from the
// server's HTML by design, so it is replaced once instead of hydrated.
for (const [address, text] of [
  [guideAddress, checklistForm.definition.settings.submitLabel],
  [`/answers/${answered.slug}`, "Was this page helpful?"],
] as const)
  test(`${address}'s in-place overlay draws its form in the server's HTML`, async ({
    page,
    baseURL,
  }) => {
    const server = await render({
      url: address,
      origin: baseURL as string,
      fetch: async (path) => answer(path),
    });
    // Drawn after the text, with its fields: nothing arrives late.
    expect(server.html).toContain(text);
    await expectHydrated(page, address, baseURL as string);
    await expect(page.getByText(text).first()).toBeVisible();
  });

test("a held page is replaced, not hydrated", async ({ page, baseURL }) => {
  await expectHydrated(page, "/pricing", baseURL as string, { held: true });
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

// After hydrating, links still move within the app, into lazily loaded
// screens too.
test("a hydrated page navigates in the app", async ({ page, baseURL }) => {
  await expectHydrated(page, "/", baseURL as string);
  await page.locator('footer a[href="/sign-in"]').first().click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await page.goBack();
  await expect(page.locator("main h1").first()).toBeVisible();
});
