import assert from "node:assert/strict";
import test from "node:test";
import {
  atMembersHome,
  defaultMembersHome,
  type MembersHome,
  membersHomeEmpty,
  membersHomePageSlug,
  membersHomePathSchema,
  membersLandingPath,
  pageHasAddress,
  pageSlugSchema,
  readMembersHome,
  reservedPaths,
  siteTemplate,
} from "@repo/contracts";
import { templateRows } from "../../src/modules/pages/template-patch.js";

// Members' home (PRD 101, part A): its address, where members land after
// signing in from the site, when the page is empty, and its system page.

test("members' home's address is a page-like path the app doesn't use", () => {
  const parse = (value: string) => membersHomePathSchema.safeParse(value);
  assert.equal(parse("/home").data, "/home");
  assert.equal(parse(" Home/ ").data, "/home");
  assert.equal(parse("/club/my-home").data, "/club/my-home");
  for (const refused of [
    "/",
    "/members",
    "/admin/home",
    "/api",
    "/two words",
    "/a/b/c/d",
    "/double--hyphen",
  ])
    assert.equal(parse(refused).success, false, refused);
  assert.ok((reservedPaths as readonly string[]).includes("members"));
});

test("a saved value a later build refuses reads as the default", () => {
  assert.deepEqual(readMembersHome(null), defaultMembersHome);
  assert.deepEqual(
    readMembersHome({ path: "/admin", landing: "home" }),
    defaultMembersHome,
  );
  assert.deepEqual(
    readMembersHome({ path: "/club", landing: "nowhere" }),
    defaultMembersHome,
  );
  assert.deepEqual(readMembersHome({ path: "/club", landing: "back" }), {
    path: "/club",
    landing: "back",
  });
});

test("an address is members' home's whatever its case, slash or query", () => {
  const settings = { path: "/home", landing: "home" } as const;
  for (const path of ["/home", "/Home/", "/home?from=email", "/home#orders"])
    assert.equal(atMembersHome(settings, path), true, path);
  for (const path of ["/", "/homes", "/home/orders", "/fr/home"])
    assert.equal(atMembersHome(settings, path), false, path);
});

test("a sign-in from the site lands where the owner chose", () => {
  const at = (landing: "home" | "app" | "back", ready = true) => ({
    path: "/club",
    landing,
    ready,
  });
  assert.equal(membersLandingPath(at("home"), "/pricing"), "/club");
  assert.equal(membersLandingPath(at("app"), "/pricing"), "/dashboard");
  assert.equal(membersLandingPath(at("back"), "/pricing"), "/pricing");
  // Nowhere to go back to: members' home.
  assert.equal(membersLandingPath(at("back"), null), "/club");
  // Members' home isn't ready (its page isn't there or published): the app.
  assert.equal(membersLandingPath(at("home", false), "/pricing"), "/dashboard");
  assert.equal(membersLandingPath(at("back", false), null), "/dashboard");
  assert.equal(membersLandingPath(at("back", false), "/pricing"), "/pricing");
});

test("members' home is empty only with nothing in any section", () => {
  const empty: MembersHome = {
    path: "/home",
    member: { name: "Ada", email: "ada@example.com" },
    continue: null,
    courses: [],
    included: [],
    downloads: [],
    membership: null,
    orders: [],
    email: {
      address: "ada@example.com",
      verified: true,
      status: null,
      topics: null,
      available: [],
    },
    offers: { courses: [], products: [], newsletter: false },
  };
  assert.equal(membersHomeEmpty(empty), true);
  const withEmail = (status: MembersHome["email"]["status"]) => ({
    ...empty,
    email: { ...empty.email, status },
  });
  assert.equal(membersHomeEmpty(withEmail("unsubscribed")), true);
  assert.equal(membersHomeEmpty(withEmail("pending")), false);
  assert.equal(membersHomeEmpty(withEmail("confirmed")), false);
  assert.equal(
    membersHomeEmpty({
      ...empty,
      downloads: [
        {
          title: "Guide",
          url: "https://example.com/d",
          expiresAt: null,
          from: "signup",
          orderNumber: null,
        },
      ],
    }),
    false,
  );
});

test("members' home is a system page in the template, with no address of its own", () => {
  assert.equal(pageHasAddress(membersHomePageSlug), false);
  // Kept under a first segment no site page could ever take, so it never
  // takes over one of the site's own pages.
  assert.equal(membersHomePageSlug.split("/")[0], "account");
  assert.ok((reservedPaths as readonly string[]).includes("account"));
  assert.equal(pageSlugSchema.safeParse(membersHomePageSlug).success, false);
  const page = siteTemplate.find((each) => each.slug === membersHomePageSlug);
  assert.ok(page, "the template has members' home");
  assert.deepEqual(
    page.sections.map((section) => section.block),
    [
      "MembersWelcome",
      "MembersOffers",
      "MembersContinue",
      "MembersCourses",
      "MembersDownloads",
      "MembersMembership",
      "MembersOrders",
      // What they're asked to review and what they wrote (PRD 129).
      "MembersReviews",
      "MembersEmail",
      "MembersProfile",
    ],
  );
  // The site patch adds it as any other template page.
  assert.ok(templateRows().some((row) => row.slug === membersHomePageSlug));
});
