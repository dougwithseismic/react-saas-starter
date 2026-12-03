import assert from "node:assert/strict";
import test from "node:test";
import {
  adminProfileInputSchema,
  handleFromName,
  isMembersPageSlug,
  memberProfileInputSchema,
  memberProfilePageSlug,
  pageHasAddress,
  pageSlugSchema,
  profileAddress,
  profileAvatarTypes,
  profileHandleSchema,
  profileLimits,
  profilePath,
  siteBlockNames,
  siteTemplate,
} from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import sharp from "sharp";
import { matchRule } from "../../src/modules/audit/actions.js";
import { squareWebp } from "../../src/modules/media/square.js";
import { memberProfilePage } from "../../src/modules/members/profiles.js";
import { templateRows } from "../../src/modules/pages/template-patch.js";

// Member profiles (PRD 101, part A2): handles, what a member may save, the
// page at /members/<handle>, the photo's crop and the admin audit rules.

const input = {
  handle: "sam-rivera",
  displayName: "Sam",
  bio: "",
  location: "",
  links: [],
  visibility: "members",
};

test("a handle is lowercase letters, numbers and single hyphens, 3 to 30", () => {
  const parse = (value: string) => profileHandleSchema.safeParse(value);
  assert.equal(parse(" @Sam-Rivera ").data, "sam-rivera");
  assert.equal(parse("sam2").data, "sam2");
  assert.equal(parse("a".repeat(profileLimits.handleMax)).success, true);
  for (const refused of [
    "ab",
    "a".repeat(profileLimits.handleMax + 1),
    "sam--rivera",
    "-sam",
    "sam-",
    "sam_rivera",
    "sam rivera",
    "sam.rivera",
    "zoë",
    // Kept for the site, so no member passes for its staff.
    "admin",
    "support",
    "staff",
    "members",
  ])
    assert.equal(parse(refused).success, false, refused);
});

test("a handle made from a name is the name's letters, or member", () => {
  assert.equal(handleFromName("Sam Rivera"), "sam-rivera");
  assert.equal(handleFromName("Zoë Ångström"), "zoe-angstrom");
  assert.equal(handleFromName("  O'Brien!! "), "o-brien");
  assert.equal(handleFromName("李雷"), "member");
  assert.equal(handleFromName("Al"), "member");
  assert.equal(handleFromName("Admin"), "member");
  // Room for "-" and six characters after it.
  const long = handleFromName("Bartholomew Montgomery-Fitzwilliam the Third");
  assert.ok(long.length <= profileLimits.handleMax - 7, long);
  assert.ok(!long.endsWith("-"), long);
});

test("an address is a profile's whatever its case or trailing slash", () => {
  assert.equal(profileAddress("/members/sam-rivera"), "sam-rivera");
  assert.equal(profileAddress("/Members/Sam-Rivera/"), "sam-rivera");
  assert.equal(profileAddress("/members/sam-rivera?from=post"), "sam-rivera");
  for (const path of [
    "/members",
    "/members/",
    "/members/sam/posts",
    "/members/admin",
    "/members/ab",
    "/fr/members/sam",
    "/membership/sam",
  ])
    assert.equal(profileAddress(path), null, path);
  assert.equal(profilePath("sam-rivera"), "/members/sam-rivera");
});

test("what a member saves: one-line fields, https links, at most five", () => {
  const parse = (change: Record<string, unknown>) =>
    memberProfileInputSchema.safeParse({ ...input, ...change });
  assert.equal(parse({}).success, true);
  assert.deepEqual(
    parse({ links: [{ url: " https://example.com/me " }] }).data?.links,
    [{ label: "", url: "https://example.com/me" }],
  );
  assert.equal(
    parse({ bio: "One\r\n\r\n\r\n\r\nTwo" }).data?.bio,
    "One\n\nTwo",
    "line breaks are kept, runs of blank lines aren't",
  );
  for (const [why, change] of [
    ["http link", { links: [{ url: "http://example.com" }] }],
    ["javascript link", { links: [{ url: "javascript:alert(1)" }] }],
    ["no host", { links: [{ url: "https://localhost" }] }],
    [
      "six links",
      {
        links: Array.from({ length: profileLimits.links + 1 }, (_, n) => ({
          url: `https://example.com/${n}`,
        })),
      },
    ],
    [
      "the same link twice",
      {
        links: [
          { url: "https://example.com/me" },
          { url: "https://Example.com/me", label: "Me" },
        ],
      },
    ],
    ["long bio", { bio: "x".repeat(profileLimits.bio + 1) }],
    ["long name", { displayName: "x".repeat(profileLimits.displayName + 1) }],
    ["two-line name", { displayName: "Sam\nRivera" }],
    ["two-line location", { location: "Lisbon\nPortugal" }],
    ["unknown visibility", { visibility: "friends" }],
    ["reserved handle", { handle: "admin" }],
    ["unknown field", { role: "admin" }],
  ] as const)
    assert.equal(parse(change).success, false, why);
  // An admin may change any one field, or take the photo off.
  assert.equal(adminProfileInputSchema.safeParse({ bio: "" }).success, true);
  assert.equal(
    adminProfileInputSchema.safeParse({ removeAvatar: true }).success,
    true,
  );
  assert.equal(
    adminProfileInputSchema.safeParse({ removeAvatar: false }).success,
    false,
  );
  assert.equal(
    adminProfileInputSchema.safeParse({ avatarId: "x" }).success,
    false,
  );
});

test("a member's page is a system page in the template, at every profile's address", () => {
  assert.equal(pageHasAddress(memberProfilePageSlug), false);
  assert.equal(isMembersPageSlug(memberProfilePageSlug), true);
  assert.equal(pageSlugSchema.safeParse(memberProfilePageSlug).success, false);
  const page = siteTemplate.find((each) => each.slug === memberProfilePageSlug);
  assert.ok(page, "the template has the member's page");
  assert.deepEqual(
    page.sections.map((section) => section.block),
    ["MemberProfile"],
  );
  assert.ok(templateRows().some((row) => row.slug === memberProfilePageSlug));
  for (const block of ["MembersProfile", "MemberProfile"])
    assert.ok((siteBlockNames as readonly string[]).includes(block), block);
  // The pages API shows it at a handle's address, and nowhere else.
  const resolve = memberProfilePage;
  assert.deepEqual(resolve("/Members/Sam-Rivera/"), {
    slug: memberProfilePageSlug,
    handle: "sam-rivera",
    path: "/members/sam-rivera",
  });
  assert.equal(resolve("/members"), null);
  assert.equal(resolve("/about"), null);
});

test("a photo is cropped square, without its metadata, and SVG is refused", async () => {
  const types = profileAvatarTypes;
  const refused = "Use a JPEG, PNG, WebP, AVIF or GIF.";
  const photo = await sharp({
    create: { width: 800, height: 400, channels: 3, background: "#c33" },
  })
    .jpeg()
    .withMetadata({ exif: { IFD0: { Artist: "Someone" } } })
    .toBuffer();
  const square = await squareWebp(photo, { size: 512, types, refused });
  const meta = await sharp(square).metadata();
  assert.equal(meta.format, "webp");
  assert.equal(meta.width, 512);
  assert.equal(meta.height, 512);
  assert.equal(meta.exif, undefined);
  const svg = new TextEncoder().encode(
    '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
  );
  await assert.rejects(
    squareWebp(svg, { size: 512, types, refused }),
    (error) =>
      error instanceof HTTPException &&
      error.status === 415 &&
      error.message === refused,
  );
});

test("an admin's change or reset of a profile is recorded against the member", () => {
  const changed = matchRule("PATCH", "/api/admin/members/profiles/u1");
  assert.equal(changed?.rule.action, "user.profile_updated");
  assert.deepEqual(changed?.params, { userId: "u1" });
  const reset = matchRule("POST", "/api/admin/members/profiles/u1/reset");
  assert.equal(reset?.rule.action, "user.profile_reset");
  assert.equal(matchRule("GET", "/api/admin/members/profiles/u1"), null);
  // A member's own changes aren't admin actions.
  assert.equal(matchRule("PUT", "/api/members/profile"), null);
});
