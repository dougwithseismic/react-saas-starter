import { expect, type Page, type Route, test } from "@playwright/test";
import {
  type CommunityAuthor,
  type CommunityMute,
  type CommunityMuteInput,
  type CommunityNotification,
  type CommunityOverview,
  type CommunityPost,
  type CommunityPreferences,
  type CommunityPreferencesInput,
  type CommunityQueue,
  type CommunityReportReason,
  type CommunityResolution,
  type CommunityThread,
  communityAddress,
  communityExcerpt,
  communityHref,
  communityMentions,
  communityPageSlug,
  communityPushOffText,
  type PollSettings,
  type PollTally,
  type PollView,
  type SitePage,
  type SpaceCard,
  siteTemplate,
  spaceLockText,
  templateContent,
} from "@repo/contracts";
import { expectControlsApart } from "./layout";
import { stubShell } from "./shell";

// The community (PRD 102, parts A1 and A2), against a stubbed API that
// keeps what members write. A member posts; another replies and mentions
// them, and the first one's bell says so and leads to the reply. A
// moderator hides a post, and members stop seeing it anywhere. A locked
// space says what opens it, and its posts are never asked for. A member
// reports a post and hears what the moderator did, never who reported it;
// notification settings save as they change; an email's link turns that
// email off. Who may read what, every count, the emails and the audit are
// tested against a database in apps/server.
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
// A post's poll (PRD 120): as written, with each member's answers.
type Poll = Omit<PollSettings, "answers"> & {
  id: string;
  answers: { id: string; label: string }[];
  closed: boolean;
  votes: Map<string, string[]>;
};
type Post = {
  id: string;
  authorId: string;
  title: string;
  body: string;
  at: string;
  hidden: boolean;
  replies: Reply[];
  poll?: Poll;
};
type Note = CommunityNotification & { userId: string };
type Report = {
  postId: string;
  reporterId: string;
  reason: CommunityReportReason;
  note: string;
  at: string;
};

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
  /** Open reports; settled ones are dropped, as the queue shows them. */
  reports: Report[] = [];
  resolutions: { postId: string; action: CommunityResolution }[] = [];
  mutes: CommunityMute[] = [];
  muteInputs: CommunityMuteInput[] = [];
  preferences: CommunityPreferences = {
    path: base,
    readOnly: false,
    email: {
      digest: "weekly",
      mentionEmails: true,
      replyEmails: true,
      eventEmails: true,
      messageEmails: true,
    },
    spaces: [{ ...general, app: "mentions", email: "mentions" }],
    sending: false,
    suppressed: false,
  };
  preferenceSaves: CommunityPreferencesInput[] = [];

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
        postNote: null,
        moderator: this.who.moderator,
        unread: 0,
        slowModeSeconds: 0,
        join: null,
      },
      {
        ...pro,
        description: "For Pro members.",
        type: "discussion",
        groupId: null,
        open: false,
        lock: proLock,
        canPost: false,
        postNote: null,
        moderator: false,
        unread: 0,
        slowModeSeconds: 0,
        join: null,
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
      queue: this.who.moderator ? this.queue().items.length : null,
      lastVisitAt: null,
      join: null,
    };
  }

  /** The moderator's queue: open reports grouped per post, never by whom. */
  queue(): CommunityQueue {
    const reported = [...new Set(this.reports.map((each) => each.postId))];
    const items = reported.flatMap((postId) => {
      const post = this.posts.find((each) => each.id === postId);
      if (!post) return [];
      const reports = this.reports.filter((each) => each.postId === postId);
      const reasons = [...new Set(reports.map((each) => each.reason))];
      const author = this.author(post.authorId);
      return [
        {
          kind: "report" as const,
          post: {
            id: post.id,
            threadId: post.id,
            reply: false,
            href: communityHref.post(base, general.slug, post.id),
            space: general,
            title: post.title,
            body: post.body,
            author: { id: author.id, name: author.name, role: author.role },
            createdAt: post.at,
            removed: post.hidden
              ? { kind: "hidden" as const, at: now, restoreUntil: null }
              : null,
          },
          reports: {
            count: reports.length,
            reasons: reasons.map((reason) => ({
              reason,
              count: reports.filter((each) => each.reason === reason).length,
            })),
            notes: reports.map((each) => each.note).filter(Boolean),
            firstAt: reports[0]?.at ?? now,
            escalated: false,
          },
        },
      ];
    });
    return {
      items,
      joins: [],
      mutes: this.mutes,
      spaces: [general],
      everywhere: false,
      admin: false,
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
      poll: !!post.poll,
    };
  }

  /** The poll on `post` as `who` sees it: the counts once they've voted, or to moderators. */
  pollView(post: Post, poll: Poll): PollView {
    const mine = poll.votes.get(this.who.id) ?? [];
    const counted = mine.length > 0 || this.who.moderator;
    const ballots = [...poll.votes.values()];
    return {
      id: poll.id,
      question: poll.question,
      answers: poll.answers.map((answer) => ({
        ...answer,
        votes: counted
          ? ballots.filter((each) => each.includes(answer.id)).length
          : null,
      })),
      multiple: poll.multiple,
      closesAt: poll.closesAt,
      closed: poll.closed,
      results: poll.results,
      anonymous: poll.anonymous,
      voters: counted ? ballots.length : null,
      mine,
      canVote: !poll.closed,
      canClose:
        !poll.closed && (post.authorId === this.who.id || this.who.moderator),
      note: counted ? null : "Vote to see the results.",
      canSeeVoters: this.who.moderator && !poll.anonymous,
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
      poll: post.poll ? this.pollView(post, post.poll) : null,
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
        path: base,
      });
    // Web push (part D): off until the server has its VAPID keys.
    if (method === "GET" && path === "/push")
      return json({ enabled: false, publicKey: null });
    if (method === "GET" && path === "/notifications")
      return json({
        notifications: this.mine()
          .map(({ userId: _, ...note }) => note)
          .reverse(),
        unread: this.mine().filter((note) => !note.read).length,
        settings: communityHref.settings(base),
      });
    if (method === "POST" && path === "/notifications/read") {
      const { ids } = request.postDataJSON() as { ids?: string[] };
      for (const note of this.mine())
        if (!ids || ids.includes(note.id)) note.read = true;
      return ok();
    }
    if (path === "/preferences") {
      if (method === "PUT") {
        const input = request.postDataJSON() as CommunityPreferencesInput;
        this.preferenceSaves.push(input);
        const changes = new Map(
          (input.spaces ?? []).map((each) => [each.id, each]),
        );
        this.preferences = {
          ...this.preferences,
          email: { ...this.preferences.email, ...input.email },
          spaces: this.preferences.spaces.map((space) => ({
            ...space,
            ...changes.get(space.id),
          })),
        };
      }
      return json(this.preferences);
    }
    if (path === "/moderation" || path.startsWith("/moderation/")) {
      if (!this.who.moderator)
        return refuse(403, "Only this space's moderators can do that");
      if (method === "GET") return json(this.queue());
      const postId = path.slice("/moderation/".length);
      const { action } = request.postDataJSON() as {
        action: CommunityResolution;
      };
      this.resolutions.push({ postId, action });
      const post = this.posts.find((each) => each.id === postId);
      if (post && action !== "dismiss") post.hidden = true;
      // Each reporter hears what was done, never by whom.
      for (const report of this.reports.filter(
        (each) => each.postId === postId,
      ))
        this.notes.push({
          userId: report.reporterId,
          id: crypto.randomUUID(),
          kind: "outcome",
          detail: action === "dismiss" ? "report_dismissed" : "report_acted",
          space: general.name,
          actors: [],
          count: 1,
          title: post?.title ?? "",
          excerpt: "",
          href: communityHref.post(base, general.slug, postId),
          read: false,
          at: new Date().toISOString(),
        });
      this.reports = this.reports.filter((each) => each.postId !== postId);
      return ok();
    }
    if (method === "POST" && path === "/mutes") {
      const input = request.postDataJSON() as CommunityMuteInput;
      this.muteInputs.push(input);
      const days = input.days ?? null;
      const mute: CommunityMute = {
        id: crypto.randomUUID(),
        userId: input.userId,
        name: this.author(input.userId).name,
        space: input.spaceId ? general : null,
        until: days
          ? new Date(Date.parse(now) + days * 86_400_000).toISOString()
          : null,
        reason: input.reason ?? "",
        createdAt: now,
      };
      this.mutes.push(mute);
      return json({ id: mute.id, userId: mute.userId });
    }
    const unmuted = /^\/mutes\/([^/]+)$/.exec(path);
    if (method === "DELETE" && unmuted) {
      this.mutes = this.mutes.filter((each) => each.id !== unmuted[1]);
      return ok();
    }
    const made = /^\/spaces\/([^/]+)\/posts$/.exec(path);
    if (method === "POST" && made) {
      if (made[1] !== general.slug)
        return refuse(403, "You can't post in this space");
      const input = request.postDataJSON() as {
        title: string;
        body: string;
        poll: PollSettings | null;
      };
      const post: Post = {
        id: crypto.randomUUID(),
        authorId: this.who.id,
        title: input.title,
        body: input.body,
        at: new Date().toISOString(),
        hidden: false,
        replies: [],
        poll: input.poll
          ? {
              ...input.poll,
              id: "poll_1",
              answers: input.poll.answers.map((answer, index) => ({
                id: `a${index + 1}`,
                label: answer.label,
              })),
              closed: false,
              votes: new Map(),
            }
          : undefined,
      };
      this.posts.push(post);
      return json({ id: post.id, space: general.slug, held: false });
    }
    const one = /^\/posts\/([^/]+)((?:\/[a-z]+){0,2})$/.exec(path);
    if (!one?.[1]) return refuse(404, "Not found");
    const post = postOf(one[1]);
    if (!post) return refuse(404, "This post isn't here");
    const tail = one[2] ?? "";
    if (method === "GET" && tail === "") return json(this.thread(post));
    if (tail.startsWith("/poll")) {
      const poll = post.poll;
      if (!poll) return refuse(404, "This post has no poll");
      if (method === "PUT" && tail === "/poll") {
        if (poll.closed) return refuse(409, "This poll has closed");
        const { choices } = request.postDataJSON() as { choices: string[] };
        if (choices.length) poll.votes.set(this.who.id, choices);
        else poll.votes.delete(this.who.id);
        return json(this.pollView(post, poll));
      }
      if (method === "POST" && tail === "/poll/close") {
        if (post.authorId !== this.who.id && !this.who.moderator)
          return refuse(403, "Only its author or a moderator can close it");
        poll.closed = true;
        return json(this.pollView(post, poll));
      }
      if (method === "GET" && tail === "/poll/results") {
        if (!this.who.moderator)
          return refuse(403, "Only this space's moderators can see that");
        const ballots = [...poll.votes.entries()];
        const tally: PollTally = {
          poll: {
            id: poll.id,
            question: poll.question,
            answers: poll.answers,
            multiple: poll.multiple,
            closesAt: poll.closesAt,
            results: poll.results,
            anonymous: poll.anonymous,
          },
          closed: poll.closed,
          voters: ballots.length,
          answers: poll.answers.map((answer) => {
            const chose = ballots.filter(([, each]) =>
              each.includes(answer.id),
            );
            return {
              ...answer,
              votes: chose.length,
              people: poll.anonymous
                ? null
                : chose.map(([id]) => ({ id, name: this.author(id).name })),
            };
          }),
          via: null,
        };
        return json(tally);
      }
    }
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
          detail: null,
          space: general.name,
          actors: [this.who.name],
          count: 1,
          title: post.title || communityExcerpt(post.body, 80),
          excerpt: communityExcerpt(body, 140),
          href: communityHref.post(base, general.slug, post.id, reply.id),
          read: false,
          at: reply.at,
        });
      return json({ id: reply.id, postId: post.id, held: false });
    }
    if (method === "POST" && tail === "/report") {
      const input = request.postDataJSON() as {
        reason: CommunityReportReason;
        note: string;
      };
      const already = this.reports.some(
        (each) => each.postId === post.id && each.reporterId === this.who.id,
      );
      if (!already)
        this.reports.push({
          postId: post.id,
          reporterId: this.who.id,
          reason: input.reason,
          note: input.note,
          at: new Date().toISOString(),
        });
      return json({ already });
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
  page.on("pageerror", (error) => {
    // WebKit reports a fetch cut short by a navigation (the realtime
    // stream's, say) as an access-control failure; it isn't one.
    if (!error.message.endsWith("due to access control checks."))
      errors.push(error.message);
  });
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

test("a member posts a poll, members vote and change their vote, a moderator sees who chose what, and its author closes it", async ({
  page,
}) => {
  const fake = await community(page);
  const poll = (scope: Page) =>
    scope.getByRole("region", { name: "Which day for the meetup?" });
  const answer = (label: string) =>
    poll(page).getByRole("listitem").filter({ hasText: label });

  // Ana writes a post with a poll.
  await page.goto(base);
  await page.getByRole("button", { name: "New post" }).click();
  const composer = page.getByRole("form", { name: "New post" });
  await composer.getByLabel("Title (optional)").fill("Meetup in January");
  await composer.getByRole("textbox", { name: "Post" }).click();
  await page.keyboard.type("Let's pick a day.");
  await composer.getByRole("button", { name: "Add a poll" }).click();
  await composer
    .getByRole("textbox", { name: "Question" })
    .fill("Which day for the meetup?");
  // One answer isn't a poll: it says so before anything is sent.
  await composer.getByLabel("Answer 1").fill("Friday");
  await composer.getByRole("button", { name: "Post", exact: true }).click();
  await expect(composer.getByRole("alert")).toContainText("Answer 2");
  expect(fake.posts).toHaveLength(0);
  await composer.getByLabel("Answer 2").fill("Saturday");
  expect(await overflowsSideways(page)).toBe(false);
  await composer.getByRole("button", { name: "Post", exact: true }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Meetup in January" }),
  ).toBeVisible();
  expect(fake.posts[0]?.poll).toMatchObject({
    question: "Which day for the meetup?",
    answers: [
      { id: "a1", label: "Friday" },
      { id: "a2", label: "Saturday" },
    ],
    multiple: false,
    results: "voters",
  });

  // The counts wait for her vote; then she sees them, and can change it.
  await expect(poll(page).getByText("Vote to see the results.")).toBeVisible();
  await poll(page).getByLabel("Friday").check();
  await poll(page).getByRole("button", { name: "Vote" }).click();
  await expect(answer("Friday")).toContainText("100% · 1 vote");
  await expect(answer("Friday")).toContainText("(your vote)");
  await expect(
    poll(page).getByText("Choose one · 1 person voted"),
  ).toBeVisible();
  await poll(page).getByRole("button", { name: "Change my vote" }).click();
  await poll(page).getByLabel("Saturday").check();
  await poll(page).getByRole("button", { name: "Save my vote" }).click();
  await expect(answer("Saturday")).toContainText("100% · 1 vote");
  await expect(answer("Friday")).toContainText("0% · 0 votes");
  expect(fake.posts[0]?.poll?.votes.get(ana.id)).toEqual(["a2"]);
  expect(await overflowsSideways(page)).toBe(false);

  // Bo finds it marked in the feed, votes, and can't close it.
  fake.who = bo;
  await page.goto(base);
  const card = page
    .getByRole("article")
    .filter({ hasText: "Meetup in January" });
  await expect(card.getByText("Poll", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Meetup in January" }).click();
  await poll(page).getByLabel("Friday").check();
  await poll(page).getByRole("button", { name: "Vote" }).click();
  await expect(answer("Friday")).toContainText("50% · 1 vote");
  await expect(poll(page).getByText("2 people voted")).toBeVisible();
  await expect(
    poll(page).getByRole("button", { name: "Close the poll" }),
  ).toHaveCount(0);
  await expect(
    poll(page).getByRole("button", { name: "See who voted" }),
  ).toHaveCount(0);

  // Mo, a moderator, sees the counts without voting, and who chose what.
  fake.who = mo;
  await page.reload();
  await expect(
    poll(page).getByText("Choose one · 2 people voted"),
  ).toBeVisible();
  await expect(
    poll(page).locator("label").filter({ hasText: "Saturday" }),
  ).toContainText("50% · 1 vote");
  await poll(page).getByRole("button", { name: "See who voted" }).click();
  const voters = poll(page).locator(".pl-voters");
  await expect(voters).toContainText(`1 vote: ${bo.name}`);
  await expect(voters).toContainText(`1 vote: ${ana.name}`);

  // Ana closes it: the counts stay, the vote can't change.
  fake.who = ana;
  await page.reload();
  await poll(page).getByRole("button", { name: "Close the poll" }).click();
  await expect(poll(page).getByText("Poll · closed")).toBeVisible();
  await expect(
    poll(page).getByRole("button", { name: "Change my vote" }),
  ).toHaveCount(0);
  await expect(answer("Saturday")).toContainText("(your vote)");
  expect(fake.posts[0]?.poll?.closed).toBe(true);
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

test("the search keeps room for its words beside the tools, on a phone too", async ({
  page,
}) => {
  const fake = await community(page);
  // A moderator has every tool: messages, moderation and settings.
  fake.who = mo;
  await page.goto(base);
  const search = page.getByRole("searchbox", { name: "Search the community" });
  await expect(search).toBeVisible();
  await expect(page.getByRole("link", { name: "Moderation" })).toBeVisible();
  // The placeholder reads in full: the tools take a row of their own
  // rather than squeeze the search.
  expect((await search.boundingBox())?.width).toBeGreaterThan(240);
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

test("a member reports a post, a moderator leaves it up and mutes its author, and the reporter hears so without being named", async ({
  page,
}) => {
  const fake = await community(page);
  const laptop: Post = {
    id: crypto.randomUUID(),
    authorId: bo.id,
    title: "Selling my old laptop",
    body: "Message me for a price.",
    at: "2026-12-01T10:00:00.000Z",
    hidden: false,
    replies: [],
  };
  fake.posts.push(laptop);

  // Ana reports it, with a reason and a note.
  await page.goto(communityHref.post(base, general.slug, laptop.id));
  await expect(
    page.getByRole("heading", { level: 1, name: "Selling my old laptop" }),
  ).toBeVisible();
  await expect(page.locator('a[href="/community/moderation"]')).toHaveCount(0);
  await page.getByRole("button", { name: "Report", exact: true }).click();
  const form = page.getByRole("dialog", { name: "Report to the moderators" });
  await form.getByRole("radio", { name: "Off topic for this space" }).check();
  await form
    .getByLabel("A note for the moderators")
    .fill("Selling isn't what this space is for");
  expect(await overflowsSideways(page)).toBe(false);
  await form.getByRole("button", { name: "Report", exact: true }).click();
  await expect(form.getByText("Thanks for telling us")).toBeVisible();
  expect(
    fake.reports.map(({ postId, reporterId, reason, note }) => ({
      postId,
      reporterId,
      reason,
      note,
    })),
  ).toEqual([
    {
      postId: laptop.id,
      reporterId: ana.id,
      reason: "off_topic",
      note: "Selling isn't what this space is for",
    },
  ]);
  const box = await form.boundingBox();
  const width = page.viewportSize()?.width ?? 0;
  expect(box && box.x >= 0 && box.x + box.width <= width).toBe(true);

  // The space's moderator finds it in the queue, grouped, never with who.
  fake.who = mo;
  await page.goto(base);
  const toQueue = page.locator('a[href="/community/moderation"]');
  await expect(toQueue).toContainText("1 waiting");
  await toQueue.click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Moderation" }),
  ).toBeVisible();
  const card = page.locator(".cm-queue-card");
  await expect(card).toContainText("1 report");
  await expect(card).toContainText("A post by Bo Lind in");
  await expect(card).toContainText("Off topic for this space");
  await expect(card).toContainText("“Selling isn't what this space is for”");
  await expect(page.getByText(ana.name)).toHaveCount(0);
  expect(await overflowsSideways(page)).toBe(false);

  // Mutes Bo in the space for a week.
  await card.getByRole("button", { name: "Mute", exact: true }).click();
  const mute = page.getByRole("dialog", { name: "Mute Bo Lind" });
  await mute.getByLabel("For").selectOption("7");
  await mute.getByLabel("Reason (moderators only)").fill("Cooling off");
  expect(await overflowsSideways(page)).toBe(false);
  await mute.getByRole("button", { name: "Mute", exact: true }).click();
  await expect
    .poll(() => fake.muteInputs)
    .toEqual([
      { userId: bo.id, spaceId: general.id, days: 7, reason: "Cooling off" },
    ]);
  const muted = page.getByRole("region", { name: "Muted" });
  await expect(muted).toContainText("Bo Lind");
  await expect(muted).toContainText("in General until");
  await expect(muted).toContainText("Cooling off");

  // Leaves the post up: the queue empties, the mute stays until lifted.
  await card.getByRole("button", { name: "Leave it up" }).click();
  await expect(
    page.getByText(
      "Nothing waiting. Reports, held posts, requests to join and reported messages show up here.",
    ),
  ).toBeVisible();
  expect(fake.resolutions).toEqual([{ postId: laptop.id, action: "dismiss" }]);
  expect(laptop.hidden).toBe(false);
  await muted.getByRole("button", { name: "Unmute" }).click();
  await expect(muted).toHaveCount(0);
  expect(fake.mutes).toEqual([]);
  expect(await overflowsSideways(page)).toBe(false);

  // Ana hears what was done, and not by whom.
  fake.who = ana;
  await page.goto(base);
  await expect(bell(page)).toHaveAccessibleName("Notifications, 1 unread");
  await bell(page).click();
  const panel = page.getByRole("dialog", { name: "Notifications" });
  await expect(
    panel.getByRole("link", {
      name: /A moderator checked your report and left the post up/,
    }),
  ).toBeVisible();
  await expect(panel.getByText(mo.name)).toHaveCount(0);
  await expect(
    panel.getByRole("link", { name: "Notification settings" }),
  ).toHaveAttribute("href", "/community/settings");
  expect(await overflowsSideways(page)).toBe(false);
});

test("a member's notification settings save as they change them", async ({
  page,
}) => {
  const fake = await community(page);
  await page.goto(base);
  await page.getByRole("link", { name: "Notification settings" }).click();
  await expect(page).toHaveURL(/\/community\/settings$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Notifications" }),
  ).toBeVisible();
  // Until the site sends email, the choices are kept for later.
  await expect(
    page.getByText("This site isn't sending email yet."),
  ).toBeVisible();
  // Push too, until the server has its keys (part D): nothing to turn on.
  await expect(page.getByText(communityPushOffText)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Turn on notifications" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", { level: 2, name: "Recent" }),
  ).toBeVisible();
  await expect(page.getByRole("radio", { name: "Every week" })).toBeChecked();
  expect(await overflowsSideways(page)).toBe(false);

  // Clicked, not checked: each box follows the saved settings a moment
  // after the click.
  await page.getByRole("radio", { name: "Every day" }).click();
  await expect(page.getByRole("radio", { name: "Every day" })).toBeChecked();
  await expect.poll(() => fake.preferenceSaves.length).toBe(1);
  await page
    .getByRole("checkbox", { name: "When someone mentions you" })
    .click();
  await expect.poll(() => fake.preferenceSaves.length).toBe(2);
  await page.getByLabel("By email, General").selectOption("none");
  await expect.poll(() => fake.preferenceSaves.length).toBe(3);
  expect(fake.preferenceSaves).toEqual([
    { email: { digest: "daily" } },
    { email: { mentionEmails: false } },
    { spaces: [{ id: general.id, email: "none" }] },
  ]);
  await expect(page.getByText("Saved.")).toBeVisible();

  // Kept: they read the same after a reload.
  await page.reload();
  await expect(page.getByRole("radio", { name: "Every day" })).toBeChecked();
  await expect(
    page.getByRole("checkbox", { name: "When someone mentions you" }),
  ).not.toBeChecked();
  await expect(page.getByLabel("By email, General")).toHaveValue("none");
  await expect(page.getByLabel("In the app, General")).toHaveValue("mentions");
  expect(await overflowsSideways(page)).toBe(false);
});

test("a community email's link turns that email off with no sign-in, and a broken one says so", async ({
  page,
}) => {
  const token = "community_token_0123456789abcdef";
  const asked: unknown[] = [];
  await page
    .context()
    .route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route("**/api/community/email/unsubscribe", (route) => {
    const body = route.request().postDataJSON() as { token: string };
    asked.push(body);
    return body.token === token
      ? route.fulfill({
          json: {
            turnedOff: "the community digest",
            settings: "/community/settings",
          },
        })
      : route.fulfill({
          status: 404,
          json: { error: { message: "This link doesn't work" } },
        });
  });

  // Cut short when copied: not even sent.
  await page.goto("/email/community?token=short");
  await expect(
    page.getByRole("heading", { name: "This link doesn't work" }),
  ).toBeVisible();
  expect(asked).toEqual([]);

  // One the server doesn't know.
  await page.goto("/email/community?token=old_token_0000000000000000");
  await expect(
    page.getByRole("heading", { name: "This link doesn't work" }),
  ).toBeVisible();

  await page.goto(`/email/community?token=${token}`);
  await expect(page.getByRole("heading", { name: "Turned off" })).toBeVisible();
  await expect(
    page.getByText("We won't send you the community digest any more."),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Notification settings" }),
  ).toHaveAttribute("href", "/community/settings");
  // Turned off once, on arrival.
  expect(
    asked.filter((each) => (each as { token: string }).token === token),
  ).toHaveLength(1);
  expect(await overflowsSideways(page)).toBe(false);
});
