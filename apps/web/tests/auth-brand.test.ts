/*
 * The sign-in pages' words and brand: what a visitor is on the way to
 * (read from their `redirect`) words the page, a paid plan's promises show
 * only with a plan chosen, and the brand is the site header's own.
 */
import {
  type PageContent,
  siteTemplate,
  templateContent,
} from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { siteBrandOf } from "../src/features/auth/brand";
import {
  type AuthIntent,
  authIntent,
  signInLine,
  signUpCopy,
} from "../src/features/auth/intent";
import { safeRedirect } from "../src/features/auth/queries";
import type { SiteResult } from "../src/features/site/queries";

/** A buyer's own product, whose plans aren't the starter demo's samples. */
const mine = false;
/** The starter's demo: the plans answer says `samples` (DEMO_EMAIL set). */
const demo = true;

const card = (
  plan: "pro" | "team",
  yearly = false,
): Extract<AuthIntent, { kind: "plan" }> => ({
  kind: "plan",
  plan,
  yearly,
  from: "pricing",
});
const paywall = (
  plan: "pro" | "team",
  yearly = false,
): Extract<AuthIntent, { kind: "plan" }> => ({
  kind: "plan",
  plan,
  yearly,
  from: "paywall",
});

describe("what a visitor on the sign-in pages is on the way to", () => {
  it("reads the community, a course and a paid plan from the redirect", () => {
    expect(authIntent("/community")).toEqual({ kind: "community" });
    expect(authIntent("/community/general/posts/42?reply=1")).toEqual({
      kind: "community",
    });
    expect(authIntent("/courses/writing-for-the-web")).toEqual({
      kind: "course",
    });
    expect(authIntent("/courses")).toEqual({ kind: "course" });
    expect(authIntent("/guides/know-your-numbers?paywall-plan=pro")).toEqual(
      paywall("pro"),
    );
    expect(
      authIntent("/pricing?paywall-plan=team&paywall-interval=year"),
    ).toEqual(paywall("team", true));
    // A plan's checkout from a community or course page is still a plan.
    expect(authIntent("/community/pro-room?paywall-plan=pro").kind).toBe(
      "plan",
    );
  });

  it("says nothing for anything else, or a redirect that wouldn't be followed", () => {
    for (const redirect of [
      undefined,
      null,
      "",
      "/",
      "/pricing",
      "/invitations/example",
      "/dashboard",
      "/communityish",
      "/coursesx/one",
      // Not followed: another site's, or malformed.
      "https://evil.example/community",
      "//evil.example/community",
      "/community\\..\\x",
      // A tab or line break a URL parser drops: `//evil.example`.
      "/\t/evil.example/community",
      "/\n/evil.example/community",
      "/\r/evil.example/organisation/billing?plan=pro",
      // Not a plan this site sells.
      "/pricing?paywall-plan=free",
      "/pricing?paywall-plan=enterprise",
    ])
      expect(authIntent(redirect), String(redirect)).toEqual({ kind: "none" });
  });
});

describe("where signing in goes on to", () => {
  it("follows a same-site path, and nothing a URL parser would read as another site", () => {
    expect(safeRedirect("/community?reply=1")).toBe("/community?reply=1");
    expect(safeRedirect("/organisation/billing?plan=pro&interval=year")).toBe(
      "/organisation/billing?plan=pro&interval=year",
    );
    for (const target of [
      undefined,
      null,
      "",
      "community",
      "https://evil.example/",
      "//evil.example/",
      "/\\evil.example/",
      // Tabs and line breaks are dropped by `new URL`: `/\t/x` is `//x`.
      "/\t/evil.example/",
      "/\r/evil.example/",
      "/\n/evil.example/",
      "/\u0000/evil.example/",
      "/community\u007f",
    ])
      expect(safeRedirect(target), JSON.stringify(target)).toBe("/dashboard");
  });
});

describe("the sign-up page's words", () => {
  const all = [
    signUpCopy({ kind: "none" }),
    signUpCopy({ kind: "community" }),
    signUpCopy({ kind: "course" }),
    signUpCopy(card("pro")),
    signUpCopy(card("team", true)),
  ];

  it("fits any site by default: no plan, team or cancelling talk", () => {
    const copy = signUpCopy(authIntent(undefined));
    expect(copy.title).toBe("Create your account");
    expect(copy.description).toBe("It's free and takes a minute.");
    expect(copy.points).toEqual([]);
  });

  it("says what they're joining on the way to the community or a course", () => {
    expect(signUpCopy(authIntent("/community")).title).toBe(
      "Join the community",
    );
    expect(signUpCopy(authIntent("/courses/one")).title).toBe(
      "Create your account to start learning",
    );
  });

  it("talks about checkout and cancelling only with a paid plan chosen", () => {
    const pro = signUpCopy(
      authIntent("/guide?paywall-plan=pro"),
      undefined,
      mine,
    );
    expect(pro.title).toBe("Create your account to start Pro");
    expect(pro.description).toBe(
      "Your account comes first, then checkout for Pro.",
    );
    expect(pro.points).toEqual([
      "Checkout is the next step",
      "Cancel any time",
    ]);
    expect(
      signUpCopy(
        authIntent("/x?paywall-plan=team&paywall-interval=year"),
        undefined,
        mine,
      ).description,
    ).toBe("Your account comes first, then checkout for Team, billed yearly.");
    for (const copy of all.slice(0, 3)) {
      expect(copy.points).toEqual([]);
      expect(`${copy.title} ${copy.description}`).not.toMatch(
        /cancel|checkout|plan/i,
      );
    }
  });

  it("never asks for a work email or promises a free plan", () => {
    for (const copy of all)
      expect(
        `${copy.title} ${copy.description} ${copy.points.join(" ")}`,
      ).not.toMatch(/work email|free plan forever|credit card/i);
  });

  it("words the sign-in line the same way", () => {
    expect(signInLine({ kind: "none" })).toBe(
      "Sign in to pick up where you left off.",
    );
    expect(signInLine({ kind: "community" })).toBe(
      "Sign in to get back to the community.",
    );
    expect(signInLine({ kind: "course" })).toBe(
      "Sign in to get back to your course.",
    );
    expect(signInLine(paywall("pro"), undefined, mine)).toBe(
      "Sign in to carry on to checkout for Pro.",
    );
  });
});

describe("a pricing card's plan on the way through sign-up", () => {
  it("reads the plan and its period from Billing's checkout address", () => {
    expect(authIntent("/organisation/billing?plan=pro&interval=year")).toEqual(
      card("pro", true),
    );
    expect(authIntent("/organisation/billing?plan=team")).toEqual(card("team"));
    // Not a plan checkout: Billing alone, or a plan it doesn't sell.
    expect(authIntent("/organisation/billing").kind).toBe("none");
    expect(authIntent("/organisation/billing?plan=free").kind).toBe("none");
  });

  it("names the picked plan and its period, and the checkout next", () => {
    const yearly = signUpCopy(
      authIntent("/organisation/billing?plan=pro&interval=year"),
      ["pro", "team"],
      mine,
    );
    expect(yearly.title).toBe("Create your account to start Pro");
    expect(yearly.description).toBe(
      "Your account comes first, then checkout for Pro, billed yearly.",
    );
    // Not known yet: checkout, as before.
    expect(signUpCopy(card("pro"), undefined, mine).description).toBe(
      "Your account comes first, then checkout for Pro.",
    );
  });

  it("promises Billing, not a checkout, when payments aren't connected", () => {
    const off = signUpCopy(card("pro", true), [], mine);
    expect(off.title).toBe("Create your account to start Pro");
    expect(off.description).toBe(
      "Your account comes first, then Billing, with Pro picked and billed yearly. Payments aren't connected here yet, so nothing is charged.",
    );
    expect(off.points).toEqual([]);
    expect(signInLine(card("team"), [], mine)).toBe(
      "Sign in to carry on to Team in Billing.",
    );
    expect(signInLine(card("team"), ["team"], mine)).toBe(
      "Sign in to carry on to checkout for Team.",
    );
  });

  it("keeps a paywall's checkout wording: it goes back to its page, not Billing", () => {
    // With nothing sold, a paywall's plan still returns to the article and
    // its checkout; only a pricing card's waits in Billing.
    const article = signUpCopy(paywall("pro", true), [], mine);
    expect(article.description).toBe(
      "Your account comes first, then checkout for Pro, billed yearly.",
    );
    expect(article.description).not.toMatch(/Billing/);
    expect(signInLine(paywall("team"), [], mine)).toBe(
      "Sign in to carry on to checkout for Team.",
    );
    expect(
      signUpCopy(authIntent("/guides/one?paywall-plan=pro"), [], mine)
        .description,
    ).toBe("Your account comes first, then checkout for Pro.");
  });
});

describe("on the starter's demo, a plan is a sample", () => {
  it("says so, and never that they're paying for the starter", () => {
    const yearly = signUpCopy(
      authIntent("/organisation/billing?plan=pro&interval=year"),
      ["pro", "team"],
      demo,
    );
    expect(yearly.title).toBe("Create your account to try Pro");
    expect(yearly.description).toBe(
      "Sample plan: this is how your customers would subscribe. Your account comes first, then checkout for Pro, billed yearly.",
    );
    const off = signUpCopy(card("pro"), [], demo);
    expect(off.title).toBe("Create your account to try Pro");
    expect(off.description).toBe(
      "Sample plan: this is how your customers would subscribe. Your account comes first, then Billing, with Pro picked. Payments aren't connected here yet, so nothing is charged.",
    );
    expect(signInLine(card("pro"), undefined, demo)).toBe(
      "Sign in to carry on to checkout for Pro, a sample plan.",
    );
    expect(signInLine(card("team"), [], demo)).toBe(
      "Sign in to carry on to Team, a sample plan, in Billing.",
    );
    // Words for anything else are the same either way.
    expect(signUpCopy({ kind: "community" }, undefined, demo)).toEqual(
      signUpCopy({ kind: "community" }, undefined, mine),
    );
  });

  it("is off unless the server says so: a buyer's copy never shows samples", () => {
    const own = signUpCopy(card("pro", true), ["pro", "team"]);
    expect(own.title).toBe("Create your account to start Pro");
    expect(own.description).not.toMatch(/sample/i);
    expect(signInLine(card("pro"))).not.toMatch(/sample/i);
  });
});

describe("the brand on the sign-in pages", () => {
  const header = siteTemplate.find((page) => page.slug === "site-header");
  if (!header) throw new Error("The template has no header");
  const page = (content: PageContent, description = "Home") => ({
    slug: "home",
    title: "Home",
    description,
    content,
    publishedAt: "2026-12-01T00:00:00.000Z",
  });
  const site = (over: Partial<NonNullable<SiteResult>> = {}): SiteResult => ({
    page: page({}, "Everything a business needs, in one place."),
    header: { ...page(templateContent(header)), slug: "site-header" },
    footer: null,
    missing: false,
    ...over,
  });

  it("is the name the site's header shows, with the home page's description", () => {
    expect(siteBrandOf(site())).toEqual({
      name: "WithSeismic Starter",
      summary: "Everything a business needs, in one place.",
    });
    // An owner's own name in the header.
    const renamed = templateContent(header);
    for (const node of Object.values(renamed))
      if (node.type.resolvedName === "SiteNav")
        node.props.brand = " Fern & Co ";
    expect(
      siteBrandOf(site({ header: { ...page(renamed), slug: "site-header" } }))
        .name,
    ).toBe("Fern & Co");
  });

  it("falls back to Site settings' name, then to no name at all", () => {
    const settings = {
      name: "Acme",
      shareImage: "",
      googleVerification: "",
    };
    expect(siteBrandOf(site({ header: null, site: settings })).name).toBe(
      "Acme",
    );
    expect(siteBrandOf(site({ header: null })).name).toBeNull();
    expect(siteBrandOf(undefined)).toEqual({ name: null, summary: null });
    expect(siteBrandOf(null)).toEqual({ name: null, summary: null });
  });

  it("takes no description from the not-found page or a page behind a password", () => {
    expect(siteBrandOf(site({ missing: true })).summary).toBeNull();
    expect(siteBrandOf(site({ locked: true })).summary).toBeNull();
    expect(siteBrandOf(site({ page: page({}, "  ") })).summary).toBeNull();
  });
});
