import { type Page as BrowserPage, expect, test } from "@playwright/test";
import type { VideoDetail, VideoSummary } from "@repo/contracts";
import { stubShell } from "./shell";

// Admin → Analytics → Videos (PRD 132): the video plays above its curves,
// a marker's time plays it from there, and a page narrows the numbers. The
// API and YouTube are stubbed, so nothing leaves the machine.
const now = new Date().toISOString();
const id = "dQw4w9WgXcQ";
const key = `youtube:${id}` as const;
const pixel = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

const summary = (views: number): VideoSummary => ({
  video: key,
  provider: "youtube",
  title: "Product tour",
  path: "/tour",
  duration: 300,
  views,
  viewers: views,
  averageWatched: 120,
  averageCoverage: 0.4,
  averageDepth: 0.45,
  completion: 0.2,
  skipRate: 0.3,
  lastViewedAt: now,
});

const detail = (path: string | null): VideoDetail => {
  const flat = new Array<number>(100).fill(0);
  return {
    days: 30,
    path,
    summary: summary(path === "/pricing" ? 8 : 38),
    retention: flat.map((_, slice) => 1 - slice / 100),
    replays: flat,
    skipped: flat,
    milestones: [25, 50, 75, 90, 95].map((percent) => ({
      percent,
      share: 1 - percent / 100,
    })),
    drops: [{ at: 90, percent: 30, fall: 0.25 }],
    peak: null,
    pages: [
      { path: "/tour", views: 30 },
      { path: "/pricing", views: 8 },
    ],
    markers: [
      {
        id: "marker_1",
        video: key,
        at: 60,
        label: "The chase starts",
        public: true,
        createdAt: now,
        updatedAt: now,
      },
    ],
  };
};

async function signedIn(page: BrowserPage) {
  await stubShell(page);
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({
      json: {
        session: {
          id: "session_e2e",
          userId: "user_e2e",
          activeOrganizationId: null,
          expiresAt: "2027-01-01T00:00:00.000Z",
          createdAt: now,
          updatedAt: now,
        },
        user: {
          id: "user_e2e",
          name: "Grace",
          email: "grace@example.com",
          emailVerified: true,
          onboardedAt: "2026-01-01T00:00:00.000Z",
          role: "admin",
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
}

test("Admin → Analytics → Videos plays the video above its curves, from a marker, and narrows to a page", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await signedIn(page);
  await page.route("**/api/admin/videos?*", (route) =>
    route.fulfill({ json: { days: 30, videos: [summary(38)] } }),
  );
  const asked: (string | null)[] = [];
  await page.route(
    `**/api/admin/videos/${encodeURIComponent(key)}?*`,
    (route) => {
      const path = new URL(route.request().url()).searchParams.get("path");
      asked.push(path);
      return route.fulfill({ json: detail(path) });
    },
  );
  await page.route("https://i.ytimg.com/**", (route) =>
    route.fulfill({ contentType: "image/png", body: pixel }),
  );
  const players: string[] = [];
  await page.route("https://www.youtube-nocookie.com/**", (route) => {
    players.push(route.request().url());
    return route.fulfill({ contentType: "text/html", body: "<p>Player</p>" });
  });

  await page.goto("/admin/analytics?view=videos");
  await page.getByRole("row", { name: /Product tour/ }).click();
  const section = page.getByRole("region", { name: "The video" });
  await expect(
    section.getByRole("heading", { name: "Product tour" }),
  ).toBeVisible();

  // The poster waits; nothing loads from YouTube until it's asked to play.
  await expect(
    section.getByRole("button", { name: "Play Product tour" }),
  ).toBeVisible();
  await expect(
    section.getByRole("link", { name: "Open on YouTube" }),
  ).toHaveAttribute("href", `https://www.youtube.com/watch?v=${id}`);
  expect(players).toEqual([]);

  // A marker's time plays it from there, with the message API on.
  const markers = section.getByRole("region", { name: "Markers" });
  await markers.getByRole("button", { name: "1:00" }).click();
  const frame = section.locator("iframe");
  await expect(frame).toHaveAttribute(
    "src",
    new RegExp(
      `/embed/${id}\\?autoplay=1&rel=0&playsinline=1&start=60&enablejsapi=1&origin=`,
    ),
  );
  await expect(frame).toHaveAttribute("title", "Product tour");

  // One page's views; the player stays.
  await section.getByRole("button", { name: /\/pricing/ }).click();
  await expect(page).toHaveURL(/videoPage=%2Fpricing/);
  await expect(
    section.getByText("The numbers above are this page's views only."),
  ).toBeVisible();
  await expect(
    section
      .locator("div", { has: page.getByText("Views", { exact: true }) })
      .last(),
  ).toContainText("8");
  expect(asked.at(-1)).toBe("/pricing");
  await expect(frame).toHaveCount(1);
  expect(errors).toEqual([]);
});
