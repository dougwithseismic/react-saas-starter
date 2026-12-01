import assert from "node:assert/strict";
import test from "node:test";
import {
  comingSoonSlug,
  isLegalSlug,
  isModePageSlug,
  maintenanceSlug,
  type PublishedItem,
  pageHasAddress,
  pageSlugSchema,
  publishedName,
  retryAfterSeconds,
  roleSeesRealSite,
  type SitePage,
  siteModeAction,
  siteStatusInputSchema,
  siteTimeLabel,
  zonedPickerMoment,
  zonedPickerValue,
} from "@repo/contracts";
import { publishTitle } from "../../src/modules/automations/publishes.js";
import { modePageAnswer } from "../../src/modules/site-status/gate.js";
import type { SiteState } from "../../src/modules/site-status/service.js";

// Coming soon and maintenance mode (PRD 92): the rules that need no
// database.

test("maintenance asks to come back at the back-by time, else in an hour", () => {
  const now = Date.parse("2026-11-30T12:00:00Z");
  assert.equal(retryAfterSeconds(null, now), 3600);
  assert.equal(retryAfterSeconds("2026-11-30T12:01:30Z", now), 90);
  assert.equal(retryAfterSeconds("2026-11-30T11:00:00Z", now), 3600);
  assert.equal(
    retryAfterSeconds(new Date("2026-11-30T13:00:00.4Z"), now),
    3601,
  );
});

test("a status takes only its own time, in the future and within a year", () => {
  const soon = new Date(Date.now() + 3_600_000).toISOString();
  const ok = (input: unknown) => siteStatusInputSchema.safeParse(input).success;
  assert.ok(ok({ mode: "live" }));
  assert.ok(ok({ mode: "coming-soon", launchAt: soon }));
  assert.ok(ok({ mode: "coming-soon", launchAt: null }));
  assert.ok(ok({ mode: "maintenance", backBy: soon }));
  assert.ok(!ok({ mode: "maintenance", launchAt: soon }));
  assert.ok(!ok({ mode: "live", backBy: soon }));
  assert.ok(!ok({ mode: "coming-soon", launchAt: "2020-01-01T00:00:00Z" }));
  assert.ok(
    !ok({
      mode: "coming-soon",
      launchAt: new Date(Date.now() + 400 * 86_400_000).toISOString(),
    }),
  );
  assert.ok(!ok({ mode: "coming-soon", launchAt: "tomorrow" }));
  assert.ok(!ok({ mode: "paused" }));
  assert.ok(!ok({ mode: "live", extra: true }));
  const wrong = siteStatusInputSchema.safeParse({
    mode: "maintenance",
    launchAt: soon,
  });
  assert.equal(
    wrong.error?.issues[0]?.message,
    "Only coming soon has a launch time",
  );
});

test("legal pages are known by their address, and the system pages by theirs", () => {
  for (const slug of ["legal", "legal/terms", "privacy", "cookie-policy"])
    assert.ok(isLegalSlug(slug), slug);
  for (const slug of ["pricing", "home", "legalese", "blog/privacy"])
    assert.ok(!isLegalSlug(slug), slug);
  assert.ok(isModePageSlug(comingSoonSlug));
  assert.ok(isModePageSlug(maintenanceSlug));
  assert.ok(!isModePageSlug("home"));
  // Kept where no page can be, so a page at /coming-soon or /maintenance
  // stays an ordinary page with its address.
  assert.equal(comingSoonSlug, "site-status/coming-soon");
  assert.equal(maintenanceSlug, "site-status/maintenance");
  for (const slug of ["coming-soon", "maintenance"]) {
    assert.ok(!isModePageSlug(slug), slug);
    assert.ok(pageHasAddress(slug), slug);
    assert.ok(pageSlugSchema.safeParse(slug).success, slug);
  }
  for (const slug of [comingSoonSlug, maintenanceSlug])
    assert.ok(!pageHasAddress(slug), slug);
  for (const slug of [comingSoonSlug, maintenanceSlug, "site-status"])
    assert.ok(!pageSlugSchema.safeParse(slug).success, slug);
  // The health check Caddy answers is no page's either.
  assert.ok(!pageSlugSchema.safeParse("healthz").success);
});

test("only admins see the real site from their session, not the read-only demo", () => {
  assert.ok(roleSeesRealSite("admin"));
  for (const role of ["viewer", "user", null, undefined])
    assert.ok(!roleSeesRealSite(role), String(role));
});

test("times are picked and read on the site's clock", () => {
  const cases = [
    [
      "2026-11-30T14:00",
      "UTC",
      "2026-11-30T14:00:00.000Z",
      "14:00 UTC on 30 November 2026",
    ],
    [
      "2026-11-30T14:00",
      "Europe/Berlin",
      "2026-11-30T13:00:00.000Z",
      "14:00 CET on 30 November 2026",
    ],
    [
      "2026-07-01T09:30",
      "America/New_York",
      "2026-07-01T13:30:00.000Z",
      "09:30 GMT-4 on 1 July 2026",
    ],
    [
      "2026-12-01T00:15",
      "Asia/Kolkata",
      "2026-11-30T18:45:00.000Z",
      "00:15 GMT+5:30 on 1 December 2026",
    ],
    // A zone the runtime doesn't know reads as UTC.
    [
      "2026-12-01T00:15",
      "Nowhere/Else",
      "2026-12-01T00:15:00.000Z",
      "00:15 UTC on 1 December 2026",
    ],
  ] as const;
  for (const [picked, zone, moment, label] of cases) {
    assert.equal(zonedPickerMoment(picked, zone), moment, `${picked} ${zone}`);
    assert.equal(zonedPickerValue(moment, zone), picked);
    assert.equal(siteTimeLabel(moment, zone), label);
  }
  // Either side of the clocks going back in London.
  assert.equal(
    zonedPickerMoment("2027-10-30T12:00", "Europe/London"),
    "2027-10-30T11:00:00.000Z",
  );
  assert.equal(
    zonedPickerMoment("2027-11-01T12:00", "Europe/London"),
    "2027-11-01T12:00:00.000Z",
  );
  assert.equal(zonedPickerMoment("", "UTC"), null);
  assert.equal(zonedPickerMoment("30/11/2026 14:00", "UTC"), null);
  assert.equal(
    siteTimeLabel("2026-11-30T14:00:00Z"),
    "14:00 UTC on 30 November 2026",
  );
});

const state = (
  mode: "coming-soon" | "maintenance",
  times: Partial<Omit<SiteState, "mode">> = {},
): SiteState & { mode: typeof mode } => ({
  mode,
  launchAt: null,
  backBy: null,
  changedAt: null,
  changedById: null,
  ...times,
});
const published = (slug: string): SitePage => ({
  page: {
    slug,
    title: `Edited ${slug}`,
    description: "",
    content: { ROOT: { type: { resolvedName: "Page" }, nodes: [], props: {} } },
    publishedAt: "2026-11-01T00:00:00.000Z",
  },
  header: { content: {}, updatedAt: "" } as never,
  footer: { content: {}, updatedAt: "" } as never,
  overlays: [{ id: "o" }] as never,
  experiments: [{ id: "e" }] as never,
  personalised: true,
  alternates: [{ language: "de", path: "/de" }] as never,
});

test("the system page answers with no header, footer, tests or overlays, and only coming soon's home is listed", async () => {
  const launchAt = new Date("2026-12-24T09:00:00Z");
  const read = async (slug: string) => published(slug);
  const home = await modePageAnswer(
    read,
    {
      kind: "closed",
      state: state("coming-soon", { launchAt }),
      timeZone: "Europe/Berlin",
    },
    { slug: "home", language: null },
  );
  assert.equal(home.page.slug, comingSoonSlug);
  assert.equal(home.page.title, `Edited ${comingSoonSlug}`);
  assert.equal(home.page.noindex, false);
  // Shared, it shows the home card, never the card of the page asked for.
  assert.equal(home.page.shareImage, "/og/home.png");
  assert.equal(home.header, null);
  assert.equal(home.footer, null);
  assert.deepEqual(home.experiments, []);
  assert.equal(home.personalised, false);
  assert.equal(home.overlays, undefined);
  assert.equal(home.alternates, undefined);
  assert.deepEqual(home.siteStatus, {
    mode: "coming-soon",
    launchAt: launchAt.toISOString(),
    backBy: null,
    timeZone: "Europe/Berlin",
  });
  for (const at of [
    { slug: "pricing", language: null },
    { slug: "home", language: "de" },
    null,
  ]) {
    const other = await modePageAnswer(
      read,
      { kind: "closed", state: state("coming-soon"), timeZone: "UTC" },
      at,
    );
    assert.equal(other.page.noindex, true, JSON.stringify(at));
    assert.equal(other.page.shareImage, "/og/home.png", JSON.stringify(at));
  }
  // The site's share image wins over the card, and the page's own over both.
  const closed = {
    kind: "closed" as const,
    state: state("coming-soon"),
    timeZone: "UTC",
  };
  const pricing = { slug: "pricing", language: null };
  assert.equal(
    (await modePageAnswer(read, closed, pricing, "/media/site.png")).page
      .shareImage,
    "/media/site.png",
  );
  const ownImage = async (slug: string) => {
    const answer = published(slug);
    return {
      ...answer,
      page: { ...answer.page, shareImage: "/media/own.png" },
    };
  };
  assert.equal(
    (await modePageAnswer(ownImage, closed, pricing, "/media/site.png")).page
      .shareImage,
    "/media/own.png",
  );
  const maintenance = await modePageAnswer(
    read,
    { kind: "closed", state: state("maintenance"), timeZone: "UTC" },
    { slug: "home", language: null },
  );
  assert.equal(maintenance.page.slug, maintenanceSlug);
  assert.equal(maintenance.page.noindex, true);
});

test("an unpublished system page falls back to the template's copy", async () => {
  const answer = await modePageAnswer(
    async () => {
      throw new Error("not published");
    },
    { kind: "closed", state: state("maintenance"), timeZone: "UTC" },
    { slug: "pricing", language: null },
  );
  assert.equal(answer.page.slug, maintenanceSlug);
  const blocks = JSON.stringify(answer.page.content);
  assert.match(blocks, /"resolvedName":"Maintenance"/);
  assert.equal(answer.header, null);
});

test("a status change reads as a sentence in publish alerts", () => {
  const by = { id: "u", email: "ada@example.com", name: "Ada" };
  const item = (title: string): PublishedItem => ({
    pageId: "site-status",
    slug: "",
    title,
    kind: "site-status",
    url: "https://example.com/admin/site/status",
    by,
    publishedAt: "2026-11-30T12:00:00.000Z",
    times: 1,
  });
  assert.equal(siteModeAction("live"), "took the site live");
  assert.equal(
    publishTitle([item("Maintenance")], false),
    "Ada put the site in maintenance mode",
  );
  assert.equal(
    publishTitle([item("Live")], true),
    "Test: Ada took the site live",
  );
  const page: PublishedItem = {
    ...item("Pricing"),
    pageId: "p",
    slug: "pricing",
    kind: "page",
  };
  assert.equal(
    publishTitle([page, item("Coming soon")], false),
    "2 changes published",
  );
  // A system page has no address to name.
  assert.equal(
    publishedName({ kind: "page", title: "Back soon", slug: maintenanceSlug }),
    "“Back soon” (shown while the site isn't live)",
  );
});
