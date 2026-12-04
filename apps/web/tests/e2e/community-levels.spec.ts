import { expect, type Page, type Route, test } from "@playwright/test";
import {
  type AdminCommunity,
  type AdminMemberPoints,
  type CommunityDirectory,
  type CommunityLevels,
  type CommunityLevelsView,
  type CommunityOverview,
  communityAddress,
  communityPageSlug,
  type DirectoryCard,
  defaultCommunityLevels,
  type LeaderboardWindow,
  type PointAdjustmentInput,
  type SitePage,
  siteTemplate,
  templateContent,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Belonging (PRD 102, part C), against a stubbed API. A member finds
// people in the directory, filtering by what's in the address; sees their
// level, the leaderboard by period and what each level opens. An admin
// renames a level, changes what earns points and corrects a member's
// points with a reason. How points are counted, who's listed and what the
// demo sees are tested against a database in apps/server.
const base = "/community";

type Person = { id: string; name: string; role: "user" | "admin" };
const ana: Person = { id: "u_ana", name: "Ana Reyes", role: "user" };
const admin: Person = { id: "u_grace", name: "Grace Hopper", role: "admin" };

const general = {
  id: "space_general",
  slug: "general",
  name: "General",
  emoji: "💬",
};

const headerPage = siteTemplate.find((page) => page.slug === "site-header");
const communityPage = siteTemplate.find(
  (page) => page.slug === communityPageSlug,
);

const members: DirectoryCard[] = [
  {
    id: "u_mo",
    name: "Mo Okafor",
    image: null,
    path: "/members/mo-okafor",
    level: 5,
    location: "Lagos",
    bio: "I run a pottery studio and teach wheel throwing online.",
    joinedAt: "2026-03-02T10:00:00.000Z",
    role: "moderator",
    fields: [],
    posts: [
      {
        title: "Pricing a ten-week course",
        href: `${base}/general/0b7c2f4e-1a2b-4c3d-8e9f-0000000000a1`,
      },
    ],
  },
  {
    id: "u_lin",
    name: "Lin Varga",
    image: null,
    path: null,
    level: 2,
    location: "Lisbon",
    bio: "Illustrator. Learning to sell prints.",
    joinedAt: "2026-11-30T10:00:00.000Z",
    role: "member",
    fields: [],
    posts: [],
  },
];

function directoryFor(url: URL): CommunityDirectory {
  const location = url.searchParams.get("location")?.toLowerCase() ?? "";
  const level = Number(url.searchParams.get("level") ?? 0);
  const list = members.filter(
    (each) =>
      each.location.toLowerCase().includes(location) && each.level >= level,
  );
  return { members: list, fields: [], total: list.length, page: 1, pages: 1 };
}

function levelsView(window: LeaderboardWindow): CommunityLevelsView {
  const ranked =
    window === "week"
      ? [{ id: "u_lin", name: "Lin Varga", points: 9, level: 2 }]
      : [
          { id: "u_mo", name: "Mo Okafor", points: 320, level: 5 },
          { id: "u_lin", name: "Lin Varga", points: 41, level: 2 },
        ];
  return {
    levels: defaultCommunityLevels.names.map((name, i) => ({
      level: i + 1,
      name: i === 1 ? "Regular" : name,
      at: defaultCommunityLevels.thresholds[i] ?? 0,
      unlocks:
        i === 3
          ? [
              {
                kind: "space",
                name: "Studio critiques",
                href: `${base}/critiques`,
              },
            ]
          : [],
    })),
    points: defaultCommunityLevels.points,
    reactionCap: 5,
    me: {
      points: 30,
      level: 3,
      name: "Level 3",
      next: { level: 4, name: "Level 4", at: 65 },
      breakdown: {
        reaction: 12,
        answer: 5,
        course: 10,
        event: 3,
        adjustment: 0,
      },
    },
    leaderboard: {
      window,
      rows: ranked.map((row, i) => ({
        ...row,
        image: null,
        path: null,
        rank: i + 1,
      })),
      me: { rank: window === "week" ? null : 14, points: 30, listed: false },
    },
  };
}

function overview(): CommunityOverview {
  return {
    path: base,
    signedIn: true,
    readOnly: false,
    groups: [],
    spaces: [
      {
        ...general,
        description: "Say hello.",
        type: "discussion",
        groupId: null,
        open: true,
        lock: null,
        canPost: true,
        postNote: null,
        moderator: false,
        unread: 0,
        slowModeSeconds: 0,
        join: null,
      },
    ],
    freshCount: 0,
    queue: null,
    lastVisitAt: null,
    join: null,
  };
}

const session = (person: Person) => ({
  session: {
    id: `session_${person.id}`,
    userId: person.id,
    activeOrganizationId: null,
    expiresAt: "2027-01-01T00:00:00.000Z",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  user: {
    id: person.id,
    name: person.name,
    email: `${person.id}@example.com`,
    emailVerified: true,
    onboardedAt: "2026-01-01T00:00:00.000Z",
    role: person.role,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
});

function sitePage(path: string): SitePage {
  if (!communityPage || !headerPage) throw new Error("Template pages missing");
  const at = communityAddress(base, path) ?? { view: "home" as const };
  return {
    page: {
      slug: communityPage.slug,
      title: communityPage.title,
      description: communityPage.description,
      content: templateContent(communityPage),
      publishedAt: "2026-01-01T00:00:00.000Z",
    },
    header: {
      slug: headerPage.slug,
      title: headerPage.title,
      description: "",
      content: templateContent(headerPage),
      publishedAt: "2026-01-01T00:00:00.000Z",
    },
    footer: null,
    path,
    community: { path: base, at },
  };
}

/** The member's side: what the directory and levels pages were asked. */
async function stubbed(page: Page) {
  const asked = { directory: [] as string[], windows: [] as string[] };
  await stubShell(page);
  await page
    .context()
    .route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: session(ana) }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) => {
      const path = new URL(route.request().url()).searchParams.get("path");
      return route.fulfill({ json: sitePage(path ?? base) });
    },
  );
  await page.route(
    (url) => url.pathname.startsWith("/api/community"),
    (route: Route) => {
      const url = new URL(route.request().url());
      const path = url.pathname.replace(/^\/api\/community/, "");
      const json = (body: unknown) => route.fulfill({ json: body });
      if (path === "") return json(overview());
      if (path === "/visit") return json({ ok: true });
      if (path === "/notifications/count")
        return json({ unread: 0, active: true });
      if (path === "/feed") return json({ posts: [], next: null });
      if (path === "/directory") {
        asked.directory.push(url.search);
        return json(directoryFor(url));
      }
      if (path === "/levels") {
        const window = (url.searchParams.get("window") ??
          "month") as LeaderboardWindow;
        asked.windows.push(window);
        return json(levelsView(window));
      }
      return route.fulfill({
        status: 404,
        json: { error: { message: "Not found" } },
      });
    },
  );
  return asked;
}

const errorsOf = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  errorsOf.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
});
test.afterEach(async ({ page }) => {
  expect(errorsOf.get(page) ?? []).toEqual([]);
});

const overflowsSideways = (page: Page) =>
  page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );

async function openFromSpaces(page: Page, isMobile: boolean, name: string) {
  if (isMobile) {
    await page.getByRole("button", { name: "Spaces" }).click();
    await page
      .getByRole("dialog", { name: "Spaces" })
      .getByRole("link", { name })
      .click();
  } else
    await page
      .getByRole("navigation", { name: "Spaces" })
      .getByRole("link", { name })
      .click();
}

test("a member finds people in the directory, filtered from the address", async ({
  page,
  isMobile,
}) => {
  const asked = await stubbed(page);
  await page.goto(base);
  await openFromSpaces(page, isMobile, "Members");
  await expect(page).toHaveURL(/\/community\/members$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Members" }),
  ).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("2 members");

  // Mo's card: their level, a moderator, where they are and a recent post.
  const mo = page.locator(".cm-member", { hasText: "Mo Okafor" });
  await expect(mo.getByRole("link", { name: "Mo Okafor" })).toHaveAttribute(
    "href",
    "/members/mo-okafor",
  );
  await expect(mo.getByText("Level 5", { exact: false })).toBeAttached();
  await expect(mo.getByText("Moderator")).toBeVisible();
  await expect(mo.getByText(/Lagos/)).toBeVisible();
  await expect(
    mo.getByRole("link", { name: "Pricing a ten-week course" }),
  ).toBeVisible();
  // Lin's profile can't be opened: their name isn't a link.
  await expect(
    page.locator(".cm-member", { hasText: "Lin Varga" }).getByRole("link"),
  ).toHaveCount(0);
  expect(await overflowsSideways(page)).toBe(false);

  // Filters go in the address, so the page reloads as it was.
  const filters = page.getByRole("form", { name: "Find members" });
  await filters.getByLabel("Location").fill("lisbon");
  await filters.getByRole("button", { name: "Find" }).click();
  await expect(page).toHaveURL(/\/community\/members\?location=lisbon$/);
  await expect(page.getByRole("status")).toHaveText("1 member");
  await expect(page.locator(".cm-member")).toHaveText(/Lin Varga/);
  await page.reload();
  await expect(filters.getByLabel("Location")).toHaveValue("lisbon");
  await expect(page.locator(".cm-member")).toHaveCount(1);

  // A level filter with no match says so, with a way back.
  await filters.getByLabel("Level").selectOption("4");
  await expect(page).toHaveURL(/level=4/);
  await expect(page.getByText("No members match those filters.")).toBeVisible();
  await page.getByRole("link", { name: "Show everyone" }).click();
  await expect(page).toHaveURL(/\/community\/members$/);
  await expect(page.locator(".cm-member")).toHaveCount(2);
  expect(asked.directory).toContain("?location=lisbon");
  expect(await overflowsSideways(page)).toBe(false);
});

test("a member sees their level, the leaderboard by period and what each level opens", async ({
  page,
  isMobile,
}) => {
  const asked = await stubbed(page);
  await page.goto(base);
  await openFromSpaces(page, isMobile, "Leaderboard");
  await expect(page).toHaveURL(/\/community\/leaderboard$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Leaderboard" }),
  ).toBeVisible();

  // Their level, and how far to the next: 30 of 20 to 65.
  await expect(
    page.getByRole("heading", { name: "Level 3: Level 3" }),
  ).toBeVisible();
  await expect(page.getByText("35 points to Level 4: Level 4")).toBeVisible();
  const bar = page.getByRole("progressbar", { name: "Progress to level 4" });
  await expect(bar).toHaveAttribute("aria-valuemin", "20");
  await expect(bar).toHaveAttribute("aria-valuenow", "30");

  // Thirty days by default, then seven from the address.
  const period = page.getByRole("navigation", { name: "Leaderboard period" });
  await expect(period.getByRole("link", { name: "30 days" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  const board = page.locator(".cm-board");
  await expect(board.locator(".cm-board-row").first()).toContainText(
    "Mo Okafor",
  );
  await expect(
    page.getByText("You're number 14 with 30 points."),
  ).toBeVisible();
  await period.getByRole("link", { name: "7 days" }).click();
  await expect(page).toHaveURL(/\?window=week$/);
  await expect(board.locator(".cm-board-row")).toHaveCount(1);
  await expect(
    page.getByText("You haven't earned points in this period yet."),
  ).toBeVisible();
  expect(asked.windows).toEqual(expect.arrayContaining(["month", "week"]));

  // Each level, with what it opens; above theirs, locked.
  const levels = page.locator(".cm-levels");
  await expect(levels.getByText("Level 2: Regular")).toBeVisible();
  const four = levels.locator(".cm-levels-row", { hasText: "Level 4" });
  await expect(
    four.getByRole("link", { name: "Studio critiques" }),
  ).toBeVisible();
  await expect(four.getByLabel("Locked")).toBeVisible();
  await expect(
    page.getByText("A reaction from someone else on your post or reply"),
  ).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);
});

/* Admin → Community → Levels ------------------------------------------------- */

const adminCommunity: AdminCommunity = {
  settings: {
    path: base,
    escalateHours: 24,
    holdFirstPosts: false,
    join: { on: false, questions: [] },
  },
  groups: [],
  spaces: [
    {
      ...general,
      description: "Say hello.",
      type: "discussion",
      access: { signedIn: true },
      accessSentence: "Every member",
      groupId: null,
      position: 0,
      posts: 0,
      slowModeSeconds: 0,
      join: { on: false, questions: [] },
    },
  ],
  moderators: [],
  courses: [],
  page: "published",
  bans: [],
  drafts: [],
  reports: { open: 0, escalated: 0, held: 0, joins: 0 },
};

test("an admin renames a level, changes what earns points and corrects a member's points", async ({
  page,
}) => {
  let levels: CommunityLevels = structuredClone(defaultCommunityLevels);
  const saves: CommunityLevels[] = [];
  const corrections: PointAdjustmentInput[] = [];
  let lin: AdminMemberPoints = {
    person: { id: "u_lin", name: "Lin Varga", email: "lin@example.com" },
    points: 41,
    level: 3,
    name: "Level 3",
    breakdown: { reaction: 26, answer: 5, course: 10, event: 0, adjustment: 0 },
    adjustments: [],
  };
  await stubShell(page);
  await page
    .context()
    .route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: session(admin) }),
  );
  await page.route("**/api/admin/community", (route) =>
    route.fulfill({ json: adminCommunity }),
  );
  await page.route("**/api/admin/community/events", (route) =>
    route.fulfill({
      json: { events: [], hosts: [], courses: [], timeZone: "Europe/London" },
    }),
  );
  await page.route("**/api/admin/community/levels", async (route) => {
    if (route.request().method() === "PUT") {
      levels = route.request().postDataJSON() as CommunityLevels;
      saves.push(levels);
    }
    return route.fulfill({ json: levels });
  });
  await page.route(
    (url) => url.pathname === "/api/admin/community/points",
    (route) =>
      route.fulfill({
        json: {
          people: [
            {
              ...lin.person,
              points: lin.points,
              level: lin.level,
            },
          ],
        },
      }),
  );
  await page.route("**/api/admin/community/points/u_lin", async (route) => {
    if (route.request().method() === "POST") {
      const input = route.request().postDataJSON() as PointAdjustmentInput;
      corrections.push(input);
      lin = {
        ...lin,
        points: lin.points + input.points,
        level: 2,
        name: "Regular",
        breakdown: { ...lin.breakdown, adjustment: input.points },
        adjustments: [
          {
            id: "adj_1",
            points: input.points,
            reason: input.reason,
            by: admin.name,
            at: "2026-12-04T09:00:00.000Z",
          },
        ],
      };
    }
    return route.fulfill({ json: lin });
  });

  await page.goto("/admin/community#levels");
  const card = page.locator("#levels");
  await expect(card.getByLabel("Level 2's name")).toHaveValue("Level 2");
  await expect(card.getByLabel("Points to reach level 1")).toBeDisabled();

  // A threshold below the one before is refused before it's sent.
  await card.getByLabel("Level 2's name").fill("Regular");
  await card.getByLabel("Points to reach level 3").fill("3");
  await expect(
    card.getByText("Each level needs more points than the one before"),
  ).toBeVisible();
  await expect(
    card.getByRole("button", { name: "Save levels" }),
  ).toBeDisabled();
  await card.getByLabel("Points to reach level 3").fill("25");
  await card.getByLabel("Your reply marked as the answer").fill("8");
  await card.getByRole("switch").click();
  await card.getByRole("button", { name: "Save levels" }).click();
  await expect.poll(() => saves.length).toBe(1);
  expect(saves[0]).toMatchObject({
    names: expect.arrayContaining(["Regular"]),
    thresholds: [0, 5, 25, 65, 155, 515, 2015, 8015, 33015],
    points: { reaction: 1, answer: 8, course: 10, event: 3 },
    leaderboard: false,
  });
  await expect(
    card.getByRole("button", { name: "Save levels" }),
  ).toBeDisabled();

  // A member's points by kind, then a correction with a reason.
  await page.getByLabel("Find a member").fill("lin");
  const row = page.locator("li", { hasText: "lin@example.com" });
  await row.getByRole("button", { name: "Points" }).click();
  await expect(row.getByText("Your reply marked as the answer")).toBeVisible();
  await row.getByRole("button", { name: "Correct" }).click();
  await expect(
    row.getByText("Enter a whole number, less than 0 to take points away"),
  ).toBeVisible();
  await row.getByLabel("Points", { exact: true }).fill("-16");
  await row.getByLabel("Reason").fill("Traded reactions with another member");
  await row.getByRole("button", { name: "Correct" }).click();
  await expect
    .poll(() => corrections)
    .toEqual([{ points: -16, reason: "Traded reactions with another member" }]);
  await expect(row.getByText("Level 2: Regular")).toBeVisible();
  await expect(
    row.getByText(/Traded reactions with another member/),
  ).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);
});
