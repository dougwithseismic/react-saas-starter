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
  authIntent,
  signInLine,
  signUpCopy,
} from "../src/features/auth/intent";
import type { SiteResult } from "../src/features/site/queries";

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
    expect(authIntent("/guides/know-your-numbers?paywall-plan=pro")).toEqual({
      kind: "plan",
      plan: "pro",
      yearly: false,
    });
    expect(
      authIntent("/pricing?paywall-plan=team&paywall-interval=year"),
    ).toEqual({ kind: "plan", plan: "team", yearly: true });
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
      // Not a plan this site sells.
      "/pricing?paywall-plan=free",
      "/pricing?paywall-plan=enterprise",
    ])
      expect(authIntent(redirect), String(redirect)).toEqual({ kind: "none" });
  });
});

describe("the sign-up page's words", () => {
  const all = [
    signUpCopy({ kind: "none" }),
    signUpCopy({ kind: "community" }),
    signUpCopy({ kind: "course" }),
    signUpCopy({ kind: "plan", plan: "pro", yearly: false }),
    signUpCopy({ kind: "plan", plan: "team", yearly: true }),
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
    const pro = signUpCopy(authIntent("/guide?paywall-plan=pro"));
    expect(pro.title).toBe("Create your account to start Pro");
    expect(pro.description).toBe(
      "Your account comes first, then checkout for Pro.",
    );
    expect(pro.points).toEqual([
      "Checkout is the next step",
      "Cancel any time",
    ]);
    expect(
      signUpCopy(authIntent("/x?paywall-plan=team&paywall-interval=year"))
        .description,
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
    expect(signInLine({ kind: "plan", plan: "pro", yearly: false })).toBe(
      "Sign in to carry on to checkout for Pro.",
    );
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
      name: "Operator Stack",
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
