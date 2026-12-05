// @vitest-environment node
/*
 * Members-only content in the server render (PRD 94). The server cuts
 * locked blocks out before the page reaches the render, so what's drawn is
 * what arrived: a sealed lock draws its paywall in the HTML (in place, or
 * over the page), with plan links that work before the page's code loads;
 * an open one draws its blocks as if it weren't there. The head marks the
 * page as paywalled, as Google asks. A coded page's <Locked> draws the
 * children or the paywall from the check its loader made, with the route's
 * title for the paywall's {page title}. With the helpers the browser
 * leans on: which locks a page holds, a paywall shown once per view, and
 * where a new account lands after social or magic-link sign-up.
 */
import {
  lockedPageNode,
  overlayStarterContent,
  overlayStarterSettings,
  type PageComponentName,
  type PageContent,
  type SitePaywall,
} from "@repo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { renderToString } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import { render } from "../src/entry-server";
import { newUserCallback } from "../src/features/auth/queries";
import {
  signUpHref,
  workspaceHref,
} from "../src/features/site/paywall/actions";
import { Locked, lockCheckOptions } from "../src/features/site/paywall/code";
import { sealedLocks } from "../src/features/site/paywall/return";
import { firstShowing, forgetShown } from "../src/features/site/paywall/shown";

const now = "2026-12-01T10:00:00.000Z";

const node = (
  name: PageComponentName,
  props: Record<string, unknown>,
  parent: string | null,
  nodes: string[] = [],
  isCanvas = false,
) => ({
  type: { resolvedName: name },
  isCanvas,
  props,
  displayName: name,
  custom: {},
  hidden: false,
  nodes,
  linkedNodes: {},
  parent,
});

function paywall(
  id: string,
  starter: "paywall-keep-reading" | "paywall-members",
): SitePaywall {
  const settings = overlayStarterSettings(starter);
  return {
    id,
    name: id,
    title: starter === "paywall-members" ? "Members only" : "Keep reading",
    settings,
    content: overlayStarterContent(starter, { settings }),
  };
}
const inline = paywall("pw-inline", "paywall-keep-reading");
const over = paywall("pw-over", "paywall-members");

/** As the server sends it to a visitor who doesn't pass. */
const sealedBlock = (): PageContent => ({
  ROOT: node("Page", {}, null, ["intro", "box"], true),
  intro: node("Text", { text: "Everyone reads this intro" }, "ROOT"),
  box: node(
    "Locked",
    {
      rule: { paid: true },
      paywall: inline.id,
      otherwise: "paywall",
      sealed: true,
    },
    "ROOT",
    [],
    true,
  ),
});
/** A "Bought a product" lock, sealed (part C). */
const sealedProducts = (): PageContent => {
  const tree = sealedBlock();
  const box = tree.box;
  if (!box) throw new Error("The lock");
  return {
    ...tree,
    box: {
      ...box,
      props: { ...box.props, rule: { products: ["prod_guide"] } },
    },
  };
};
/** As the server sends it to a visitor who passes. */
const openBlock = (): PageContent => ({
  ROOT: node("Page", {}, null, ["intro", "box"], true),
  intro: node("Text", { text: "Everyone reads this intro" }, "ROOT"),
  box: node(
    "Locked",
    { rule: { paid: true }, paywall: null, otherwise: "paywall" },
    "ROOT",
    ["inside"],
    true,
  ),
  inside: node("Text", { text: "The members' numbers" }, "box"),
});
/** A page locked as a whole, its first section shown. */
const sealedPage = (): PageContent => ({
  ROOT: node("Page", {}, null, ["intro", lockedPageNode], true),
  intro: node("Text", { text: "The first section" }, "ROOT"),
  [lockedPageNode]: node(
    "Locked",
    {
      rule: { plans: ["team"] },
      paywall: over.id,
      otherwise: "paywall",
      sealed: true,
      page: true,
    },
    "ROOT",
    [],
    true,
  ),
});

const renderPage = (
  content: PageContent,
  extra: Record<string, unknown> = {},
  // The plans checkout sells yearly (GET /api/billing/plans).
  yearly: string[] = ["pro", "team"],
) =>
  render({
    url: "/report",
    origin: "https://example.com",
    fetch: async (url: string) => {
      const parsed = new URL(url, "http://ssr.local");
      if (parsed.pathname === "/api/billing/plans")
        return Response.json({ yearly });
      if (parsed.pathname === "/api/pages")
        return Response.json({
          page: {
            slug: "report",
            title: "The report",
            description: "Numbers",
            content,
            publishedAt: now,
          },
          header: null,
          footer: null,
          experiments: [],
          personalised: false,
          ...extra,
        });
      return Response.json({ error: "Not found" }, { status: 404 });
    },
  });

const ldJson = (result: Awaited<ReturnType<typeof render>>) =>
  JSON.stringify(result.head.meta.filter((entry) => "script:ld+json" in entry));

let sealed: Awaited<ReturnType<typeof render>>;
let open: Awaited<ReturnType<typeof render>>;
let page: Awaited<ReturnType<typeof render>>;
let plain: Awaited<ReturnType<typeof render>>;
let fallback: Awaited<ReturnType<typeof render>>;
let products: Awaited<ReturnType<typeof render>>;
let monthly: Awaited<ReturnType<typeof render>>;
beforeAll(async () => {
  sealed = await renderPage(sealedBlock(), {
    paywalled: true,
    paywalls: [inline],
  });
  open = await renderPage(openBlock(), { paywalled: true });
  page = await renderPage(sealedPage(), { paywalled: true, paywalls: [over] });
  plain = await renderPage({
    ROOT: node("Page", {}, null, ["intro"], true),
    intro: node("Text", { text: "Nothing locked" }, "ROOT"),
  });
  fallback = await renderPage(sealedBlock(), { paywalled: true });
  products = await renderPage(sealedProducts(), {
    paywalled: true,
    paywalls: [inline],
  });
  monthly = await renderPage(
    sealedBlock(),
    { paywalled: true, paywalls: [inline] },
    [],
  );
  // A cold run transforms the whole app first.
}, 30_000);

describe("a sealed Locked block", () => {
  it("draws its paywall in place, under what everyone reads", () => {
    expect(sealed.status).toBe(200);
    const html = sealed.html;
    expect(html).toContain("Everyone reads this intro");
    expect(html).toMatch(/class="site-locked" data-display="inline"/);
    expect(html).toContain("Subscribe to keep reading");
    expect(html.indexOf("Everyone reads this intro")).toBeLessThan(
      html.indexOf("site-locked"),
    );
    // The fade over the text above, unseen by screen readers.
    expect(html).toMatch(/class="site-paywall-fade" aria-hidden="true"/);
    expect(html).not.toContain("site-locked-open");
  });

  it("offers the plans that open it as links to sign up, then checkout", () => {
    const back = encodeURIComponent("/report?paywall-plan=pro");
    expect(sealed.html).toContain(`href="/sign-up?redirect=${back}"`);
    expect(sealed.html).toContain(
      `href="/sign-up?redirect=${encodeURIComponent("/report?paywall-plan=team")}"`,
    );
    expect(sealed.html).toContain(
      `href="/sign-in?redirect=${encodeURIComponent("/report")}"`,
    );
    // Why it's locked, in words.
    expect(sealed.html).toContain("members on any of our paid plans");
  });

  it("offers each plan monthly or yearly, monthly to start with (PRD 125)", () => {
    expect(sealed.html).toMatch(/<legend class="sr-only">Prices<\/legend>/);
    expect(sealed.html).toMatch(
      /type="radio"[^>]*checked=""[^>]*value="month"/,
    );
    expect(sealed.html).toContain(">Yearly<");
    // Yearly comes back to the page's checkout with the yearly price.
    expect(signUpHref("/report?tab=2", "pro", "year")).toBe(
      `/sign-up?redirect=${encodeURIComponent("/report?tab=2&paywall-plan=pro&paywall-interval=year")}`,
    );
    expect(signUpHref("/report?paywall-interval=year", "team", "month")).toBe(
      `/sign-up?redirect=${encodeURIComponent("/report?paywall-plan=team")}`,
    );
    expect(workspaceHref("/report", "pro", "year")).toBe(
      `/onboarding?step=workspace&redirect=${encodeURIComponent("/report?paywall-plan=pro&paywall-interval=year")}`,
    );
  });

  it("offers monthly only while checkout sells no plan yearly", () => {
    expect(monthly.html).toContain("Everyone reads this intro");
    expect(monthly.html).toContain("£15 a month");
    expect(monthly.html).not.toContain(">Yearly<");
    expect(monthly.html).not.toContain("a year");
  });

  it("marks the page as paywalled for search engines", () => {
    const data = ldJson(sealed);
    expect(data).toContain('"isAccessibleForFree":false');
    expect(data).toContain('"cssSelector":".site-locked"');
    expect(ldJson(plain)).not.toContain("isAccessibleForFree");
  });

  it("asks a products lock's buyers whether they bought it, not whether they're members", () => {
    expect(sealed.html).toContain("Already a member?");
    expect(products.html).toContain("Already bought it?");
    expect(products.html).not.toContain("Already a member?");
    expect(products.html).toContain(
      `href="/sign-in?redirect=${encodeURIComponent("/report")}"`,
    );
  });

  it("still says what it's for when no paywall is published", () => {
    expect(fallback.html).toContain("Keep reading with a membership");
    expect(fallback.html).toMatch(/class="site-locked"/);
  });
});

describe("an open Locked block", () => {
  it("draws its blocks as if it weren't there", () => {
    expect(open.html).toMatch(
      /<div class="site-locked-open">[\s\S]*The members&#x27; numbers/,
    );
    expect(open.html).not.toMatch(/class="site-locked"/);
    expect(open.html).not.toContain("Subscribe to keep reading");
  });
});

describe("a page locked as a whole", () => {
  it("shows its first section, then the paywall over the page", () => {
    expect(page.html).toContain("The first section");
    expect(page.html).toMatch(/class="site-locked" data-display="page"/);
    expect(page.html).toContain(
      `href="/sign-up?redirect=${encodeURIComponent("/report?paywall-plan=team")}"`,
    );
    // Only Team opens it.
    expect(page.html).not.toContain(
      encodeURIComponent("/report?paywall-plan=pro"),
    );
  });
});

describe("<Locked> in a coded page", () => {
  async function renderCoded(
    open: boolean,
    { shows = inline, title }: { shows?: SitePaywall; title?: string } = {
      title: "Reports",
    },
  ) {
    const client = new QueryClient();
    client.setQueryData(lockCheckOptions({ plans: ["team"] }).queryKey, {
      open,
      signedIn: true,
      paywall: open ? null : shows,
    });
    const router = createRouter({
      routeTree: createRootRoute({
        head: () => ({ meta: [{ title: "Team reports | Example" }] }),
        component: () => (
          <Locked rule={{ plans: ["team"] }} title={title}>
            <p>Team reports</p>
          </Locked>
        ),
      }),
      history: createMemoryHistory({ initialEntries: ["/reports"] }),
    });
    await router.load();
    return renderToString(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
  }

  it("draws the children for a visitor who passes", async () => {
    const html = await renderCoded(true);
    expect(html).toContain("Team reports");
    expect(html).not.toContain("data-locked-code");
  });

  it("draws the paywall for one who doesn't", async () => {
    const html = await renderCoded(false);
    expect(html).not.toContain("Team reports");
    expect(html).toContain("data-locked-code");
    expect(html).toContain("Subscribe to keep reading");
    expect(html).toContain(
      `href="/sign-up?redirect=${encodeURIComponent("/reports?paywall-plan=team")}"`,
    );
  });

  it("says {page title} with the route's own title when it's given none", async () => {
    // The members starter's words, drawn in place.
    const words = { ...over, settings: inline.settings };
    const html = await renderCoded(false, { shows: words });
    expect(html).toContain("Team reports | Example is for members");
    expect(html).not.toContain("{page title}");
  });

  it("draws only its place over the page until the page's code runs", async () => {
    // The dialog opens once the page hydrates, so the server's HTML and the
    // browser's first render agree.
    const html = await renderCoded(false, { shows: over, title: "Reports" });
    expect(html).toContain("site-locked-place");
    expect(html).toContain("Members only.");
    expect(html).not.toContain("is for members");
  });
});

describe("the locks a page holds", () => {
  it("are the sealed ones reachable from the page, in its order", () => {
    const content = {
      ROOT: node("Page", {}, null, ["first", "wrap"], true),
      first: node(
        "Locked",
        { rule: { signedIn: true }, sealed: true, paywall: "pw-a" },
        "ROOT",
        [],
        true,
      ),
      wrap: node("Section", {}, "ROOT", ["inner"], true),
      inner: node(
        "Locked",
        { rule: { plans: ["team"] }, sealed: true, paywall: null },
        "wrap",
        [],
        true,
      ),
      // Not on the page: no lock of its.
      loose: node("Locked", { rule: { paid: true }, sealed: true }, null),
    } as unknown as PageContent;
    expect(sealedLocks(content)).toEqual([
      { id: "first", rule: { signedIn: true }, paywall: "pw-a", page: false },
      { id: "inner", rule: { plans: ["team"] }, paywall: null, page: false },
    ]);
    expect(sealedLocks(undefined)).toEqual([]);
    // A page lock that allows free reads says so (PRD 94, part B): the
    // browser asks for its own copy when the server's had no meter.
    const metered = {
      ROOT: node("Page", {}, null, ["locked-page"], true),
      "locked-page": node(
        "Locked",
        { rule: { paid: true }, sealed: true, page: true, meter: true },
        "ROOT",
        [],
        true,
      ),
    } as unknown as PageContent;
    expect(sealedLocks(metered)).toEqual([
      {
        id: "locked-page",
        rule: { paid: true },
        paywall: null,
        page: true,
        meter: true,
      },
    ]);
  });
});

describe("a locked answer's render", () => {
  // The HTML route varies a render that locks on the visitor's cookies
  // (PRD 94, part B): an answer's lock counts as a page's does.
  const renderAnswer = (extra: Record<string, unknown>) =>
    render({
      url: "/answers/zebras",
      origin: "https://example.com",
      fetch: async (url: string) => {
        const parsed = new URL(url, "http://ssr.local");
        if (parsed.pathname === "/api/answers/zebras")
          return Response.json({
            answer: {
              slug: "zebras",
              question: "Can zebras read?",
              shortAnswer: "Some of the time.",
              topics: [],
              author: null,
              publishedAt: now,
              updatedAt: now,
              readingMinutes: 1,
              body: "",
              nextStep: { label: "Get in touch", href: "/contact", text: "" },
            },
            related: [],
            ...extra,
          });
        if (parsed.pathname === "/api/pages")
          return Response.json({
            page: {
              slug: "",
              title: "Home",
              description: "",
              content: { ROOT: node("Page", {}, null, [], true) },
              publishedAt: now,
            },
            header: null,
            footer: null,
            experiments: [],
            personalised: false,
          });
        return Response.json({ error: "Not found" }, { status: 404 });
      },
    });

  it("says it locks when the answer is sealed", async () => {
    const locked = await renderAnswer({
      paywalled: true,
      sealed: { rule: { paid: true }, paywall: null, opensAt: null },
    });
    expect(locked.html).toContain("Can zebras read?");
    expect(locked.locks).toBe(true);
    expect((await renderAnswer({})).locks).toBe(false);
  }, 30_000);
});

describe("a paywall shown", () => {
  it("counts once per page view, however many locks show it", () => {
    forgetShown();
    expect(firstShowing("pw-a")).toBe(true);
    expect(firstShowing("pw-a")).toBe(false);
    expect(firstShowing("pw-b")).toBe(true);
    forgetShown();
    expect(firstShowing("pw-a")).toBe(true);
  });
});

describe("a new account's first stop", () => {
  it("is onboarding, carrying the page it came from when that's ours", () => {
    expect(
      newUserCallback("https://example.com", "/report?paywall-plan=pro"),
    ).toBe(
      `https://example.com/onboarding?redirect=${encodeURIComponent("/report?paywall-plan=pro")}`,
    );
    expect(newUserCallback("https://example.com", "//evil.example/x")).toBe(
      "https://example.com/onboarding",
    );
    expect(newUserCallback("https://example.com", null)).toBe(
      "https://example.com/onboarding",
    );
  });
});
