import { expect, type Page, type Route, test } from "@playwright/test";
import {
  type CommunityAuthor,
  type CommunityNotification,
  type CommunityOverview,
  type CommunityPost,
  type CommunityThread,
  communityAddress,
  communityExcerpt,
  communityHref,
  communityMentions,
  communityPageSlug,
  type SitePage,
  type SpaceCard,
  siteTemplate,
  spaceLockText,
  templateContent,
} from "@repo/contracts";
import { expectControlsApart } from "./layout";
import { stubShell } from "./shell";

// The community (PRD 102, part A1), against a stubbed API that keeps what
// members write. A member posts; another replies and mentions them, and
// the first one's bell says so and leads to the reply. A moderator hides a
// post, and members stop seeing it anywhere. A locked space says what
// opens it, and its posts are never asked for. Who may read what, every
// count and the audit are tested against a database in apps/server.
const now = "2026-12-02T09:00:00.000Z";
const base = "/community";

// `profile`: their page (PRD 101, part A2), when they have one.
type Person = {
  id: string;
  name: string;
  moderator: boolean;
  profile?: string;
};
const ana: Person = {
  id: "u_ana",
  name: "Ana Reyes",
  moderator: false,
  profile: "/members/ana-reyes",
};
const bo: Person = { id: "u_bo", name: "Bo Lind", moderator: false };
const mo: Person = { id: "u_mo", name: "Mo Okafor", moderator: true };
const people = [ana, bo, mo];

type Reply = { id: string; authorId: string; body: string; at: string };
type Post = {
  id: string;
  authorId: string;
  title: string;
  body: string;
  at: string;
  hidden: boolean;
  replies: Reply[];
};
type Note = CommunityNotification & { userId: string };

const general = {
  id: "space_general",
  slug: "general",
  name: "General",
  emoji: "💬",
};
const pro = { id: "space_pro", slug: "pro", name: "Pro lounge", emoji: "⭐" };
const proLock = spaceLockText({ plans: ["pro"] }, { signedIn: true });

/** The header from the template, so the bell has somewhere to be. */
const headerPage = siteTemplate.find((page) => page.slug === "site-header");
const communityPage = siteTemplate.find(
  (page) => page.slug === communityPageSlug,
);

/** One community, kept as members change it, answering as `who`. */
class FakeCommunity {
  who: Person = ana;
  posts: Post[] = [];
  notes: Note[] = [];
  feedsAsked: string[] = [];
  hides: string[] = [];

  author(id: string): CommunityAuthor {
    const person = people.find((each) => each.id === id);
    return {
      id,
      name: person?.name ?? "Former member",
      image: null,
      role: person?.moderator ? "moderator" : "member",
      path: person?.profile ?? null,
    };
  }

  seen(post: Post) {
    return !post.hidden || this.who.moderator;
  }

  spaces(): SpaceCard[] {
    return [
      {
        ...general,
        description: "Say hello and share what you're working on.",
        type: "discussion",
        groupId: null,
        open: true,
        lock: null,
        canPost: true,
        moderator: this.who.moderator,
        unread: 0,
      },
      {
        ...pro,
        description: "For Pro members.",
        type: "discussion",
        groupId: null,
        open: false,
        lock: proLock,
        canPost: false,
        moderator: false,
        unread: 0,
      },
    ];
  }

  overview(): CommunityOverview {
    return {
      path: base,
      signedIn: true,
      readOnly: false,
      groups: [],
      spaces: this.spaces(),
      freshCount: 0,
      lastVisitAt: null,
    };
  }

  card(post: Post): CommunityPost {
    const last = post.replies.at(-1)?.at ?? post.at;
    return {
      id: post.id,
      space: general,
      author: this.author(post.authorId),
      title: post.title,
      excerpt: communityExcerpt(post.body),
      image: null,
      question: false,
      answered: false,
      pinned: false,
      closed: false,
      createdAt: post.at,
      activityAt: last,
      replies: post.replies.length,
      reactions: [],
      unread: false,
      fresh: false,
      removed: post.hidden
        ? { kind: "hidden", at: now, restoreUntil: null }
        : null,
    };
  }

  thread(post: Post): CommunityThread {
    const mine = post.authorId === this.who.id;
    const moderate = this.who.moderator;
    return {
      post: {
        ...this.card(post),
        body: post.body,
        link: null,
        editedAt: null,
        answerId: null,
        can: {
          edit: mine,
          delete: mine || moderate,
          moderate,
          reply: true,
          answer: false,
        },
      },
      replies: post.replies.map((reply) => ({
        id: reply.id,
        author: this.author(reply.authorId),
        body: reply.body,
        quote: null,
        createdAt: reply.at,
        editedAt: null,
        reactions: [],
        answer: false,
        unread: false,
        can: {
          edit: reply.authorId === this.who.id,
          delete: reply.authorId === this.who.id || moderate,
          moderate,
        },
        removed: null,
      })),
      names: Object.fromEntries(people.map((each) => [each.id, each.name])),
      replyNote: null,
    };
  }

  mine() {
    return this.notes.filter((note) => note.userId === this.who.id);
  }

  async answer(route: Route) {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^\/api\/community/, "");
    const method = request.method();
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, json: body });
    const refuse = (status: number, message: string) =>
      json({ error: { message } }, status);
    const ok = () => json({ ok: true });
    const postOf = (id: string) => {
      const post = this.posts.find((each) => each.id === id);
      return post && this.seen(post) ? post : null;
    };

    if (method === "GET" && path === "") return json(this.overview());
    if (method === "POST" && path === "/visit") return ok();
    if (method === "GET" && path === "/feed") {
      const space = url.searchParams.get("space");
      this.feedsAsked.push(space ?? "");
      if (space === pro.slug) return refuse(403, proLock);
      const posts = this.posts
        .filter((post) => this.seen(post))
        .map((post) => this.card(post))
        .reverse();
      return json({ posts, pinned: [], next: null });
    }
    if (method === "GET" && path === "/members") {
      const q = (url.searchParams.get("q") ?? "").toLowerCase();
      return json({
        people: people
          .filter((each) => each.id !== this.who.id)
          .filter((each) => each.name.toLowerCase().includes(q))
          .map(({ id, name }) => ({ id, name })),
      });
    }
    if (method === "GET" && path === "/notifications/count")
      return json({
        unread: this.mine().filter((note) => !note.read).length,
        active: true,
      });
    if (method === "GET" && path === "/notifications")
      return json({
        notifications: this.mine()
          .map(({ userId: _, ...note }) => note)
          .reverse(),
        unread: this.mine().filter((note) => !note.read).length,
      });
    if (method === "POST" && path === "/notifications/read") {
      const { ids } = request.postDataJSON() as { ids?: string[] };
      for (const note of this.mine())
        if (!ids || ids.includes(note.id)) note.read = true;
      return ok();
    }
    const made = /^\/spaces\/([^/]+)\/posts$/.exec(path);
    if (method === "POST" && made) {
      if (made[1] !== general.slug)
        return refuse(403, "You can't post in this space");
      const input = request.postDataJSON() as { title: string; body: string };
      const post: Post = {
        id: crypto.randomUUID(),
        authorId: this.who.id,
        title: input.title,
        body: input.body,
        at: new Date().toISOString(),
        hidden: false,
        replies: [],
      };
      this.posts.push(post);
      return json({ id: post.id, space: general.slug });
    }
    const one = /^\/posts\/([^/]+)(\/[a-z]+)?$/.exec(path);
    if (!one?.[1]) return refuse(404, "Not found");
    const post = postOf(one[1]);
    if (!post) return refuse(404, "This post isn't here");
    const tail = one[2] ?? "";
    if (method === "GET" && tail === "") return json(this.thread(post));
    if (method === "POST" && tail === "/read") return ok();
    if (method === "GET" && tail === "/reactions")
      return json({ reactions: [] });
    if (method === "POST" && tail === "/replies") {
      const { body } = request.postDataJSON() as { body: string };
      const reply: Reply = {
        id: crypto.randomUUID(),
        authorId: this.who.id,
        body,
        at: new Date().toISOString(),
      };
      post.replies.push(reply);
      // As the server does: each person mentioned once, the post's author
      // told of the reply unless the reply mentions them, never yourself.
      const mentioned = communityMentions(body).filter(
        (id) => id !== this.who.id && people.some((each) => each.id === id),
      );
      const told = [
        ...mentioned.map((userId) => ({ userId, kind: "mention" as const })),
        ...(post.authorId !== this.who.id && !mentioned.includes(post.authorId)
          ? [{ userId: post.authorId, kind: "reply" as const }]
          : []),
      ];
      for (const { userId, kind } of told)
        this.notes.push({
          userId,
          id: crypto.randomUUID(),
          kind,
          actors: [this.who.name],
          count: 1,
          title: post.title || communityExcerpt(post.body, 80),
          excerpt: communityExcerpt(body, 140),
          href: communityHref.post(base, general.slug, post.id, reply.id),
          read: false,
          at: reply.at,
        });
      return json({ id: reply.id, postId: post.id });
    }
    if (method === "POST" && tail === "/hide") {
      if (!this.who.moderator)
        return refuse(403, "Only this space's moderators can do that");
      post.hidden = true;
      this.hides.push(post.id);
      return ok();
    }
    return refuse(404, "Not found");
  }
}

const session = (person: Person) => ({
  session: {
    id: `session_${person.id}`,
    userId: person.id,
    activeOrganizationId: null,
    expiresAt: "2027-01-01T00:00:00.000Z",
    createdAt: now,
    updatedAt: now,
  },
  user: {
    id: person.id,
    name: person.name,
    email: `${person.id}@example.com`,
    emailVerified: true,
    onboardedAt: "2026-01-01T00:00:00.000Z",
    role: "user",
    createdAt: now,
    updatedAt: now,
  },
});

/** The community's page, at any address under it, with the site header. */
function sitePage(path: string): SitePage {
  if (!communityPage || !headerPage) throw new Error("Template pages missing");
  const at = communityAddress(base, path) ?? { view: "home" as const };
  return {
    page: {
      slug: communityPage.slug,
      title: communityPage.title,
      description: communityPage.description,
      content: templateContent(communityPage),
      publishedAt: now,
    },
    header: {
      slug: headerPage.slug,
      title: headerPage.title,
      description: "",
      content: templateContent(headerPage),
      publishedAt: now,
    },
    footer: null,
    path,
    community: { path: base, at },
  };
}

async function community(page: Page) {
  const fake = new FakeCommunity();
  await stubShell(page);
  await page
    .context()
    .route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: session(fake.who) }),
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
    (route) => fake.answer(route),
  );
  return fake;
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

const bell = (page: Page) =>
  page.getByRole("button", { name: /^Notifications, / });

test("a member posts, another replies and mentions them, and the first one's bell leads to it", async ({
  page,
}) => {
  const fake = await community(page);

  // Ana starts the first conversation.
  await page.goto(base);
  await expect(
    page.getByRole("heading", { level: 1, name: "Community" }),
  ).toBeVisible();
  await expect(
    page.getByText("No posts yet. Start the first conversation."),
  ).toBeVisible();
  await expect(bell(page)).toHaveAccessibleName("Notifications, none unread");
  expect(await overflowsSideways(page)).toBe(false);
  // The section's bare-controls reset leaves the community's fields alone:
  // the search text starts clear of its icon, and fields keep their border.
  const search = page.getByRole("searchbox", { name: "Search the community" });
  expect(
    await search.evaluate((field) => getComputedStyle(field).paddingLeft),
  ).toBe("36px");
  await page.getByRole("button", { name: "New post" }).click();
  const composer = page.getByRole("form", { name: "New post" });
  const title = composer.getByLabel("Title (optional)");
  expect(
    await title.evaluate((field) => getComputedStyle(field).borderTopWidth),
  ).toBe("1px");
  await title.fill("Launch week notes");
  await composer.getByRole("textbox", { name: "Post" }).click();
  await page.keyboard.type("Shipping on Friday. Anyone else?");
  expect(await overflowsSideways(page)).toBe(false);
  await composer.getByRole("button", { name: "Post", exact: true }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Launch week notes" }),
  ).toBeVisible();
  const [post] = fake.posts;
  expect(post).toMatchObject({
    authorId: ana.id,
    title: "Launch week notes",
    body: "Shipping on Friday. Anyone else?",
  });
  await expect(page).toHaveURL(new RegExp(`/community/general/${post?.id}$`));

  // Bo finds it in the feed, replies and mentions her.
  fake.who = bo;
  await page.goto(base);
  await page.getByRole("link", { name: "Launch week notes" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Launch week notes" }),
  ).toBeVisible();
  await expect(page.getByText("Shipping on Friday.")).toBeVisible();
  // Her name leads to her profile's page.
  await expect(
    page.locator("a.cm-author-link", { hasText: ana.name }).first(),
  ).toHaveAttribute("href", "/members/ana-reyes");
  const reply = page.getByRole("form", { name: "Reply" });
  await reply.getByRole("textbox", { name: "Reply" }).click();
  await page.keyboard.type("Same here,");
  await reply.getByRole("button", { name: "Mention" }).click();
  const mention = page.getByRole("dialog", { name: "Mention someone" });
  await mention.getByPlaceholder("Type a name").fill("Ana");
  await mention.getByRole("button", { name: ana.name }).click();
  await expect(mention).toHaveCount(0);
  await expect(
    reply.getByRole("textbox", { name: "Reply" }).getByText(`@${ana.name}`),
  ).toBeVisible();
  await reply.getByRole("button", { name: "Reply", exact: true }).click();
  await expect(page.getByRole("heading", { name: "1 reply" })).toBeVisible();
  // The member's name from the server, marked as a mention.
  await expect(page.locator(".cm-reply-list .cm-mention")).toHaveText(
    `@${ana.name}`,
  );
  const body = post?.replies[0]?.body ?? "";
  expect(body).toContain("Same here,");
  expect(body).toContain(`[@${ana.name}](#member-${ana.id})`);
  // One notification, for Ana: the mention, not a reply as well.
  expect(fake.notes.map(({ userId, kind }) => ({ userId, kind }))).toEqual([
    { userId: ana.id, kind: "mention" },
  ]);
  await expect(bell(page)).toHaveAccessibleName("Notifications, none unread");
  expect(await overflowsSideways(page)).toBe(false);

  // Ana's bell says so, and leads to the reply.
  fake.who = ana;
  await page.goto(base);
  await expect(bell(page)).toHaveAccessibleName("Notifications, 1 unread");
  await bell(page).click();
  const panel = page.getByRole("dialog", { name: "Notifications" });
  const item = panel.getByRole("link", { name: /Bo Lind mentioned you/ });
  await expect(item).toContainText("Launch week notes");
  expect(await overflowsSideways(page)).toBe(false);
  await item.click();
  await expect(page).toHaveURL(
    new RegExp(`/community/general/${post?.id}#reply-${post?.replies[0]?.id}$`),
  );
  await expect(page.getByRole("heading", { name: "1 reply" })).toBeVisible();
  await expect(bell(page)).toHaveAccessibleName("Notifications, none unread");
  expect(fake.notes.every((note) => note.read)).toBe(true);
  expect(await overflowsSideways(page)).toBe(false);
});

test("a moderator hides a post, and members stop seeing it", async ({
  page,
}) => {
  const fake = await community(page);
  const wins: Post = {
    id: crypto.randomUUID(),
    authorId: bo.id,
    title: "Weekly wins",
    body: "What went well this week?",
    at: "2026-12-01T09:00:00.000Z",
    hidden: false,
    replies: [],
  };
  const laptop: Post = {
    id: crypto.randomUUID(),
    authorId: bo.id,
    title: "Selling my old laptop",
    body: "Message me for a price.",
    at: "2026-12-01T10:00:00.000Z",
    hidden: false,
    replies: [],
  };
  fake.posts.push(wins, laptop);
  const laptopHref = communityHref.post(base, general.slug, laptop.id);

  // A member has no moderation on someone else's post.
  await page.goto(communityHref.post(base, general.slug, wins.id));
  await expect(
    page.getByRole("heading", { level: 1, name: "Weekly wins" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Hide" })).toHaveCount(0);

  // The space's moderator hides the laptop sale.
  fake.who = mo;
  await page.goto(laptopHref);
  await expect(
    page.getByRole("heading", { level: 1, name: "Selling my old laptop" }),
  ).toBeVisible();
  const actions = page.locator(".cm-post .cm-actions-row");
  await expectControlsApart(actions);
  await actions.getByRole("button", { name: "Hide" }).click();
  await expect(
    page.getByText("Hidden by a moderator: members don't see it."),
  ).toBeVisible();
  await expect(
    actions.getByRole("button", { name: "Show again" }),
  ).toBeVisible();
  expect(fake.hides).toEqual([laptop.id]);
  expect(await overflowsSideways(page)).toBe(false);

  // Members: not in the feed, and its address says it isn't here.
  fake.who = ana;
  await page.goto(base);
  await expect(page.getByRole("link", { name: "Weekly wins" })).toBeVisible();
  await expect(page.getByText("Selling my old laptop")).toHaveCount(0);
  await page.goto(laptopHref);
  await expect(
    page.getByText("This post isn't here. It may have been removed or moved."),
  ).toBeVisible();
  await expect(page.getByText("Message me for a price.")).toHaveCount(0);
  expect(await overflowsSideways(page)).toBe(false);
});

test("a body the page can't draw says so, and a made-up mention is plain text", async ({
  page,
}) => {
  const fake = await community(page);
  const odd: Post = {
    id: crypto.randomUUID(),
    authorId: bo.id,
    title: "An odd thread",
    body: "Replies below.",
    at: "2026-12-01T09:00:00.000Z",
    hidden: false,
    replies: [
      {
        // Thousands of quotes deep: the server refuses one now, but one
        // kept from before still mustn't take the thread down.
        id: crypto.randomUUID(),
        authorId: bo.id,
        body: `${">".repeat(20_000)}deep`,
        at: "2026-12-01T09:05:00.000Z",
      },
      {
        // A link written to look like a mention of someone it never named.
        id: crypto.randomUUID(),
        authorId: ana.id,
        body: `Thanks [@${bo.name}](#member-${bo.id}), and [@Zed Admin](#member-u_zed)`,
        at: "2026-12-01T09:10:00.000Z",
      },
    ],
  };
  fake.posts.push(odd);
  await page.goto(communityHref.post(base, general.slug, odd.id));
  await expect(
    page.getByRole("heading", { level: 1, name: "An odd thread" }),
  ).toBeVisible();
  const replies = page.locator(".cm-reply-list");
  await expect(replies.getByText("This post can't be shown.")).toBeVisible();
  // The rest of the thread reads as usual.
  await expect(replies.locator(".cm-mention")).toHaveText([`@${bo.name}`]);
  await expect(replies.getByText("@Zed Admin")).toBeVisible();
  await expect(page.getByRole("link", { name: "@Zed Admin" })).toHaveCount(0);
  expect(await overflowsSideways(page)).toBe(false);
});

test("a locked space says what opens it, and its posts are never asked for", async ({
  page,
  isMobile,
}) => {
  const fake = await community(page);
  await page.goto(base);
  await expect(
    page.getByText("No posts yet. Start the first conversation."),
  ).toBeVisible();
  // Beside the feed on a wide screen; in a drawer on a phone.
  if (isMobile) {
    await expect(page.getByRole("navigation", { name: "Spaces" })).toBeHidden();
    await page.getByRole("button", { name: "Spaces" }).click();
    await expect(page.getByRole("dialog", { name: "Spaces" })).toBeVisible();
  }
  const spaces = page.getByRole("navigation", { name: "Spaces" });
  await expect(spaces.getByRole("link", { name: /General/ })).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);
  await spaces.getByRole("link", { name: /Pro lounge/ }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: /Pro lounge/ }),
  ).toBeVisible();
  await expect(page.getByText(proLock)).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Spaces" })).toBeHidden();
  await expect(page.getByRole("button", { name: "New post" })).toHaveCount(0);
  expect(fake.feedsAsked).not.toContain(pro.slug);
  expect(await overflowsSideways(page)).toBe(false);
});
