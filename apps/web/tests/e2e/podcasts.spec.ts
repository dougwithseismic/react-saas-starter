import { expect, type Page, test } from "@playwright/test";
import {
  type AdminPost,
  emptyPodcastShow,
  newsletterPageSlugList,
  newsletterPageSlugs,
  type PageList,
  type PodcastAdmin,
  type PodcastPublic,
  type PublicPost,
  podcastChecks,
  type SitePage,
  siteTemplate,
  templateContent,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Podcasts (PRD 122, part A), against a stubbed API. An episode's page has
// a player that plays, skips and changes speed, and says what the episode
// is. A signed-in member's "Listen in your podcast app" gives their own
// private feed address and makes a new one when asked; a visitor on a
// members' episode meets the player locked and is sent to sign in for the
// private feed. In the editor, choosing "Members only" for an episode adds
// the paywall break the paid episode needs. Admin → Newsletter → Podcast
// lists what Apple still needs and saves the show. The feeds, the audio's
// access checks and a cancelled member losing paid episodes are tested
// against a database in apps/server.
const now = "2026-12-01T10:00:00.000Z";
const audioId = "a1b2c3d4e5f60718293a4b5c6d7e8f90";

/** A short MP3 of silence: an ID3 header and MPEG frames. */
function mp3(frames = 96) {
  const frame = new Array(417).fill(0);
  frame.splice(0, 4, 0xff, 0xfb, 0x90, 0x64);
  return Buffer.from([
    ...[0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0],
    ...Array.from({ length: frames }, () => frame).flat(),
  ]);
}

const episodePost = (paid: boolean): PublicPost => ({
  id: "post_episode",
  slug: "episode-twelve",
  title: "Episode 12: pricing the second product",
  subtitle: "Two founders on what they charged and why.",
  cover: null,
  authors: [],
  topics: [],
  publishedAt: "2026-11-20T09:00:00.000Z",
  paid,
  readingMinutes: 1,
  body: "Show notes: the **pricing page** we talk about.",
  paidBody: null,
  sealed: paid ? { rule: { paid: true }, paywall: "" } : null,
  updatedAt: now,
  seoTitle: "",
  seoDescription: "",
  episode: {
    duration: 2_700,
    number: 12,
    season: 2,
    type: "full",
    explicit: true,
    paid,
    audio: paid
      ? null
      : {
          src: "/newsletter/podcast/audio/post_episode.mp3",
          mime: "audio/mpeg",
        },
  },
  poll: null,
});

function postPage(post: PublicPost): SitePage {
  const page = siteTemplate.find(
    (entry) => entry.slug === newsletterPageSlugs.post,
  );
  if (!page) throw new Error("No post page in the template");
  return {
    page: {
      slug: page.slug,
      title: page.title,
      description: page.description,
      content: templateContent(page),
      publishedAt: now,
    },
    header: null,
    footer: null,
    path: `/newsletter/${post.slug}`,
    newsletter: { kind: "post", post, preview: false },
  };
}

const podcastPublic: PodcastPublic = {
  title: "Fieldnotes",
  feedUrl: "https://example.com/newsletter/podcast.xml",
  appleUrl: "https://podcasts.apple.com/podcast/id123",
  spotifyUrl: "",
  paidEpisodes: true,
};

const session = (role: "user" | "admin") => ({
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
    name: "Ada",
    email: "ada@example.com",
    emailVerified: true,
    onboardedAt: "2026-01-01T00:00:00.000Z",
    role,
    createdAt: now,
    updatedAt: now,
  },
});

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

/** The site, the pages API answering `post`, signed in or not. */
async function site(
  page: Page,
  post: PublicPost,
  signedIn: "user" | null = null,
) {
  await page
    .context()
    .route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/comments/**", (route) =>
    route.fulfill({ status: 404, json: { message: "Not stubbed" } }),
  );
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    signedIn
      ? route.fulfill({ json: session(signedIn) })
      : route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) => route.fulfill({ json: postPage(post) }),
  );
  await page.route("**/api/newsletter/podcast", (route) =>
    route.fulfill({ json: podcastPublic }),
  );
  // Ranges answered as the server does: Safari won't play audio without.
  const audio = mp3();
  await page.route("**/newsletter/podcast/audio/*.mp3", (route) => {
    const range = /bytes=(\d+)-(\d*)/.exec(
      route.request().headers().range ?? "",
    );
    if (!range)
      return route.fulfill({
        contentType: "audio/mpeg",
        headers: { "Accept-Ranges": "bytes" },
        body: audio,
      });
    const start = Number(range[1]);
    const end = Math.min(
      range[2] ? Number(range[2]) : audio.length - 1,
      audio.length - 1,
    );
    return route.fulfill({
      status: 206,
      contentType: "audio/mpeg",
      headers: {
        "Accept-Ranges": "bytes",
        "Content-Range": `bytes ${start}-${end}/${audio.length}`,
      },
      body: audio.subarray(start, end + 1),
    });
  });
}

test("an episode's page plays it, and a member's Listen gives their own feed address", async ({
  page,
}) => {
  const post = episodePost(false);
  await site(page, post, "user");
  const asks: { reset: boolean }[] = [];
  await page.route("**/api/newsletter/podcast/feed", (route) => {
    const body = route.request().postDataJSON() as { reset: boolean };
    asks.push(body);
    const token = body.reset ? "n2.sig2" : "n1.sig1";
    return route.fulfill({
      json: { url: `https://example.com/newsletter/podcast/${token}.xml` },
    });
  });
  await page.goto(`/newsletter/${post.slug}`);
  const episode = page.getByRole("region", { name: "Episode" });
  await expect(episode).toBeVisible();
  await expect(
    episode.getByText("Episode 12 · Season 2 · 45 min · Explicit"),
  ).toBeVisible();

  // Speed cycles without the audio; play waits for it.
  const speed = episode.getByRole("button", { name: /^Speed: 1 times/ });
  await speed.click();
  await expect(
    episode.getByRole("button", { name: /^Speed: 1.25 times/ }),
  ).toBeVisible();
  await episode.getByRole("button", { name: `Play ${post.title}` }).click();
  await expect(
    episode.getByRole("button", { name: `Pause ${post.title}` }),
  ).toBeVisible();
  await expect
    .poll(() =>
      episode
        .locator("audio")
        .evaluate((audio: HTMLAudioElement) => audio.playbackRate),
    )
    .toBe(1.25);
  await episode.getByRole("button", { name: `Pause ${post.title}` }).click();
  await expect(
    episode.getByRole("button", { name: `Play ${post.title}` }),
  ).toBeVisible();
  await expect(episode.getByRole("alert")).toHaveCount(0);

  // Listen: the member's own address, and a new one when asked.
  const listen = episode.getByRole("button", {
    name: "Listen in your podcast app",
  });
  await listen.click();
  await expect(listen).toHaveAttribute("aria-expanded", "true");
  // "Follow on" the show's Apple page, then the feed's "Open in" links.
  await expect(
    episode.getByRole("link", { name: "Apple Podcasts" }).first(),
  ).toHaveAttribute("href", podcastPublic.appleUrl);
  await expect(episode.getByLabel("The free episodes' feed")).toHaveValue(
    podcastPublic.feedUrl,
  );
  await episode.getByRole("button", { name: "Show my private feed" }).click();
  const mine = episode.getByLabel("Your private feed");
  await expect(mine).toHaveValue(
    "https://example.com/newsletter/podcast/n1.sig1.xml",
  );
  await expect(
    episode.getByRole("link", { name: "Overcast" }).first(),
  ).toHaveAttribute("href", /overcast/);
  await episode.getByRole("button", { name: "Make a new address" }).click();
  await expect(
    episode.getByText("The old address stops working"),
  ).toBeVisible();
  await episode.getByRole("button", { name: "Make a new address" }).click();
  await expect(mine).toHaveValue(
    "https://example.com/newsletter/podcast/n2.sig2.xml",
  );
  expect(asks).toEqual([{ reset: false }, { reset: true }]);
  expect(await overflowsSideways(page)).toBe(false);
});

test("a visitor on a members' episode meets the player locked and is sent to sign in", async ({
  page,
}) => {
  const post = episodePost(true);
  await site(page, post);
  await page.goto(`/newsletter/${post.slug}`);
  const episode = page.getByRole("region", { name: "Episode" });
  await expect(
    episode.getByText("This episode is for members. What opens it is below."),
  ).toBeVisible();
  await expect(episode.getByRole("button", { name: /^Play / })).toHaveCount(0);
  await expect(episode.locator("audio")).toHaveCount(0);
  await expect(page.getByText("Upgrade to keep reading")).toBeVisible();

  await episode
    .getByRole("button", { name: "Listen in your podcast app" })
    .click();
  await expect(
    episode.getByRole("link", { name: "Sign in to get it" }),
  ).toHaveAttribute("href", /sign-in.*episode-twelve/);
  await expect(episode.getByLabel("The free episodes' feed")).toHaveValue(
    podcastPublic.feedUrl,
  );
  await expect(
    episode.getByRole("button", { name: "Show my private feed" }),
  ).toHaveCount(0);
  expect(await overflowsSideways(page)).toBe(false);
});

// --- Admin -------------------------------------------------------------

const pages: PageList = {
  pages: newsletterPageSlugList.map((slug) => ({
    id: `page_${slug.replace("/", "_")}`,
    slug,
    title: slug,
    status: "published",
    hasUnpublishedChanges: false,
    publishedAt: now,
    updatedAt: now,
    updatedBy: null,
    draftedByAgent: false,
    passwordProtected: false,
    passwordFolder: null,
    importedFrom: null,
  })),
  folderPasswords: [],
};

/** An admin, with the newsletter's admin API stubbed. */
async function admin(page: Page) {
  await stubShell(page);
  await page.route("**/api/admin/**", (route) =>
    route.fulfill({ status: 404, json: { message: "Not stubbed" } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: session("admin") }),
  );
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: pages }),
  );
  await page.route("**/api/admin/paywalls", (route) =>
    route.fulfill({ json: { paywalls: [] } }),
  );
  await page.route("**/api/admin/authors", (route) =>
    route.fulfill({ json: { authors: [] } }),
  );
  await page.route("**/api/admin/topics", (route) =>
    route.fulfill({ json: { topics: [] } }),
  );
}

const adminPost: AdminPost = {
  id: "post_episode",
  kind: "post",
  title: "Episode 12: pricing the second product",
  slug: "episode-twelve",
  subtitle: "",
  cover: null,
  body: "Show notes.",
  paidBody: "",
  design: null,
  access: null,
  authorIds: [],
  topicIds: [],
  delivery: "web",
  subject: "",
  subjectB: "",
  subjectTest: null,
  preheader: "",
  seoTitle: "",
  seoDescription: "",
  segment: { audience: "all", topics: [], segmentId: null },
  comments: true,
  episode: {
    audioId,
    duration: 2_700,
    number: 12,
    season: 2,
    type: "full",
    explicit: false,
    paid: false,
  },
  poll: null,
  status: "draft",
  scheduledAt: null,
  publishedAt: null,
  createdAt: now,
  updatedAt: now,
  agentDrafted: false,
  scheduleRequest: null,
  send: null,
};

test("an admin makes an episode members only, which adds the lock it needs", async ({
  page,
}) => {
  await admin(page);
  const api = "/api/admin/newsletter";
  const saves: Record<string, unknown>[] = [];
  await page.route(`**${api}/posts/${adminPost.id}`, (route) => {
    if (route.request().method() === "PUT") {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      saves.push(body);
      const { baseUpdatedAt: _base, ...fields } = body;
      return route.fulfill({
        json: { ...adminPost, ...fields, updatedAt: "2026-12-01T10:05:00Z" },
      });
    }
    return route.fulfill({ json: adminPost });
  });
  await page.route(`**/api/admin/media/${audioId}`, (route) =>
    route.fulfill({
      json: {
        id: audioId,
        kind: "audio",
        visibility: "public",
        filename: "episode-12.mp3",
        mime: "audio/mpeg",
        bytes: 43_000_000,
        width: null,
        height: null,
        alt: "",
        focus: null,
        folder: "",
        renditions: [],
        placeholder: null,
        color: null,
        url: "",
        src: "",
        thumb: "",
        revision: "r1",
        uploadedBy: null,
        usedOn: [],
        video: null,
        createdAt: now,
        updatedAt: now,
      },
    }),
  );
  await page.goto(`/admin/newsletter/${adminPost.id}`);
  await expect(page.getByText("episode-12.mp3")).toBeVisible();
  await expect(page.getByRole("spinbutton", { name: /^Episode/ })).toHaveValue(
    "12",
  );
  await expect(page.getByRole("spinbutton", { name: /^Season/ })).toHaveValue(
    "2",
  );

  await page.getByRole("checkbox", { name: "Members only" }).check();
  await expect(
    page.getByText("Only readers past the paywall break hear it"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => saves.length).toBe(1);
  expect(saves[0]).toMatchObject({
    episode: { ...adminPost.episode, paid: true },
    access: { rule: expect.any(Object) },
  });
  expect(await overflowsSideways(page)).toBe(false);
});

function overview(show = emptyPodcastShow, free = 1): PodcastAdmin {
  const checks = podcastChecks(show, {
    artwork: { width: 3000, height: 3000 },
    freeEpisodes: free,
  });
  return {
    show,
    title: show.title || "Acme",
    feedUrl: "https://example.com/newsletter/podcast.xml",
    artwork: {
      id: "f0e1d2c3b4a5968778695a4b3c2d1e0f",
      filename: "cover.jpg",
      thumb: "/media/f0e1d2c3b4a5968778695a4b3c2d1e0f/thumb.webp",
      width: 3000,
      height: 3000,
      url: "https://example.com/newsletter/podcast/artwork/f0e1-r1.jpg",
    },
    checks,
    ready: checks.every((check) => check.ok || !check.required),
    episodes: { free, paid: 2 },
    privateFeeds: 14,
    updatedAt: now,
  };
}

test("Admin → Podcast lists what Apple still needs and saves the show", async ({
  page,
}) => {
  await admin(page);
  const puts: Record<string, unknown>[] = [];
  // What the server holds: a save changes it, and the page refetches.
  let current = overview({
    ...emptyPodcastShow,
    artworkId: "f0e1d2c3b4a5968778695a4b3c2d1e0f",
  });
  await page.route("**/api/admin/newsletter/podcast", (route) => {
    if (route.request().method() === "PUT") {
      const body = route.request().postDataJSON() as PodcastAdmin["show"];
      puts.push(body);
      current = { ...overview(body), updatedAt: "2026-12-01T10:05:00Z" };
    }
    return route.fulfill({ json: current });
  });
  await page.goto("/admin/newsletter/podcast");
  await expect(page.getByText("Not ready yet")).toBeVisible();
  const needs = page.getByRole("list", { name: "What they need" });
  await expect(needs.getByText("Describe the show")).toBeVisible();
  await expect(
    needs.getByText("Choose one of Apple's categories."),
  ).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Public feed" })).toHaveValue(
    "https://example.com/newsletter/podcast.xml",
  );
  await expect(page.getByText(/14 members/)).toBeVisible();

  await page
    .getByRole("textbox", { name: "Description" })
    .fill("Two founders on pricing, every other Tuesday.");
  await page.getByRole("combobox", { name: "Category", exact: true }).click();
  await page.getByRole("option", { name: "Business", exact: true }).click();
  await page.getByRole("combobox", { name: /^Subcategory/ }).click();
  await page.getByRole("option", { name: "Entrepreneurship" }).click();
  await page
    .getByRole("textbox", { name: "Owner's email" })
    .fill("not-an-email");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(
    page.getByText("Check the marked fields before saving."),
  ).toBeVisible();
  expect(puts).toEqual([]);

  await page
    .getByRole("textbox", { name: "Owner's email" })
    .fill("hosts@example.com");
  await page.getByRole("button", { name: "Save" }).click();
  await expect.poll(() => puts.length).toBe(1);
  expect(puts[0]).toMatchObject({
    description: "Two founders on pricing, every other Tuesday.",
    category: "Business",
    subcategory: "Entrepreneurship",
    ownerEmail: "hosts@example.com",
  });
  await expect(page.getByText("Ready to submit")).toBeVisible();
  await expect(needs.getByText("Business › Entrepreneurship")).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);
});
