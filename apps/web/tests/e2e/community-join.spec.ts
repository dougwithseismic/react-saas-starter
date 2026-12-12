import { expect, type Page, type Route, test } from "@playwright/test";
import {
  type AdminCommunity,
  type CommunityDirectory,
  type CommunityOverview,
  type CommunityQueue,
  type CommunitySettings,
  communityAddress,
  communityPageSlug,
  defaultCommunityLevels,
  type JoinQuestion,
  type JoinRequestInput,
  type JoinSettings,
  type JoinState,
  type ProfileField,
  type ProfileFieldInput,
  type SitePage,
  siteTemplate,
  templateContent,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Questions before joining and profile fields (PRD 124, part A), against
// a stubbed API. A new member answers the community's questions and
// waits; a moderator approves or declines from the queue; an admin turns
// approval on with a question and adds a profile field; a member filters
// the directory by a field's answer. Who's let in, who decides and what
// the demo sees are tested against a database in apps/server.
const base = "/community";

type Person = { id: string; name: string; role: "user" | "admin" };
const bo: Person = { id: "u_bo", name: "Bo Lind", role: "user" };
const admin: Person = { id: "u_grace", name: "Grace Hopper", role: "admin" };

const general = {
  id: "space_general",
  slug: "general",
  name: "General",
  emoji: "💬",
};

const questions: JoinQuestion[] = [
  {
    id: "why",
    label: "What brings you here?",
    kind: "text",
    options: [],
    required: true,
  },
  {
    id: "stage",
    label: "Where are you at?",
    kind: "choice",
    options: ["Idea", "Selling"],
    required: false,
  },
];

const headerPage = siteTemplate.find((page) => page.slug === "site-header");
const communityPage = siteTemplate.find(
  (page) => page.slug === communityPageSlug,
);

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

function overview(
  join: JoinState | null,
  { queue = null }: { queue?: number | null } = {},
): CommunityOverview {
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
        open: !join,
        lock: join
          ? "Ask to join the community: answer a few questions and a moderator will let you in."
          : null,
        canPost: !join,
        postNote: null,
        moderator: queue !== null,
        unread: 0,
        slowModeSeconds: 0,
        join: null,
      },
    ],
    freshCount: 0,
    queue,
    lastVisitAt: null,
    join,
  };
}

/** The site's page and the community's API, answered by `community`. */
async function stubSite(
  page: Page,
  person: Person,
  community: (path: string, route: Route, url: URL) => unknown,
) {
  await stubShell(page);
  await page
    .context()
    .route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: session(person) }),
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
    async (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname.replace(/^\/api\/community/, "");
      if (path === "/visit") return route.fulfill({ json: { ok: true } });
      if (path === "/notifications/count")
        return route.fulfill({ json: { unread: 0, active: true } });
      if (path === "/feed")
        return route.fulfill({ json: { posts: [], next: null } });
      const body = await community(path, route, url);
      if (body === undefined)
        return route.fulfill({
          status: 404,
          json: { error: { message: "Not found" } },
        });
      return route.fulfill({ json: body });
    },
  );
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

test("signing up from the community's join button goes straight into the community", async ({
  page,
}) => {
  let signedIn = false;
  await stubSite(page, bo, (path) =>
    path === "" ? overview(null) : undefined,
  );
  // A new account: signed out, then signed in but never onboarded.
  const fresh = session(bo);
  await page.route("**/api/auth/get-session*", (route) =>
    signedIn
      ? route.fulfill({
          json: { ...fresh, user: { ...fresh.user, onboardedAt: null } },
        })
      : route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route("**/api/auth-methods", (route) =>
    route.fulfill({
      json: {
        magicLink: false,
        passkey: false,
        twoFactor: false,
        social: [],
        emailVerification: false,
        passwordReset: true,
      },
    }),
  );
  await page.route("**/api/auth/sign-up/email", (route) => {
    signedIn = true;
    return route.fulfill({
      json: { token: null, user: { ...fresh.user, onboardedAt: null } },
    });
  });

  await page.goto(`/sign-up?redirect=${encodeURIComponent(base)}`);
  await page.getByLabel("Name").fill("Bo Lind");
  await page.getByLabel(/email/i).fill("u_bo@example.com");
  await page
    .getByLabel("Password", { exact: true })
    .fill("a long passphrase of words");
  await page.getByRole("button", { name: "Create account" }).click();
  // No workspace or team steps: those wait until they open the app.
  await expect(page).toHaveURL((url) => url.pathname === base);
  // Signed in and in: the community's own heading and composer.
  await expect(
    page.getByRole("heading", { level: 1, name: "Community" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "New post" })).toBeVisible();
});

test("a new member answers the community's questions and waits for approval", async ({
  page,
}) => {
  let join: JoinState = {
    questions,
    status: "none",
    askedAt: null,
    retryAt: null,
  };
  const sent: JoinRequestInput[] = [];
  await stubSite(page, bo, (path, route) => {
    if (path === "") return overview(join);
    if (path === "/join" && route.request().method() === "POST") {
      sent.push(route.request().postDataJSON() as JoinRequestInput);
      join = { ...join, status: "pending", askedAt: new Date().toISOString() };
      return join;
    }
  });

  await page.goto(base);
  const form = page.getByRole("form", { name: "Ask to join" });
  await expect(
    form.getByText(/^Ask to join the community: answer a few questions/),
  ).toBeVisible();
  // The feed and the composer wait until they're in.
  await expect(page.getByRole("button", { name: "New post" })).toHaveCount(0);

  // A required question left blank is caught before it's sent.
  await form.getByRole("button", { name: "Ask to join" }).click();
  await expect(form.getByRole("alert")).toHaveText(
    'Answer "What brings you here?"',
  );
  expect(sent).toEqual([]);

  await form
    .getByLabel("What brings you here?")
    .fill("  I'm opening a pottery shop  ");
  await form
    .getByRole("group", { name: "Where are you at? (optional)" })
    .getByLabel("Idea")
    .check();
  expect(await overflowsSideways(page)).toBe(false);
  await form.getByRole("button", { name: "Ask to join" }).click();
  await expect
    .poll(() => sent)
    .toEqual([
      {
        answers: [
          { questionId: "why", answer: "I'm opening a pottery shop" },
          { questionId: "stage", answer: "Idea" },
        ],
      },
    ]);
  // Waiting now: said once, with no form.
  await expect(page.getByRole("status")).toHaveText(
    /Your request to join the community is waiting for approval/,
  );
  await expect(page.getByRole("form", { name: "Ask to join" })).toHaveCount(0);
});

test("a moderator approves one request and declines another from the queue", async ({
  page,
}) => {
  let joins: CommunityQueue["joins"] = [
    {
      id: "jr_bo",
      person: { id: bo.id, name: bo.name, path: "/members/bo-lind" },
      space: null,
      answers: [
        { label: "What brings you here?", answer: "Opening a pottery shop" },
        { label: "Where are you at?", answer: "Idea" },
      ],
      createdAt: "2026-12-03T10:00:00.000Z",
    },
    {
      id: "jr_cy",
      person: { id: "u_cy", name: "Cy Moss", path: null },
      space: general,
      answers: [],
      createdAt: "2026-12-03T11:00:00.000Z",
    },
  ];
  const decided: string[] = [];
  await stubSite(page, admin, (path, route) => {
    if (path === "") return overview(null, { queue: joins.length });
    if (path === "/moderation")
      return {
        items: [],
        joins,
        mutes: [],
        spaces: [general],
        everywhere: true,
        admin: true,
      } satisfies CommunityQueue;
    const match = /^\/join-requests\/([^/]+)\/(approve|decline)$/.exec(path);
    if (match && route.request().method() === "POST") {
      const [, id, action] = match;
      decided.push(`${action} ${id}`);
      const found = joins.find((each) => each.id === id);
      joins = joins.filter((each) => each.id !== id);
      return { ok: true, userId: found?.person.id ?? "" };
    }
  });

  await page.goto(`${base}/moderation`);
  const section = page.getByRole("region", { name: "Asking to join" });
  const boCard = section.locator(".cm-queue-card", { hasText: bo.name });
  await expect(boCard).toContainText("asked to join the community");
  await expect(boCard.getByRole("link", { name: bo.name })).toHaveAttribute(
    "href",
    "/members/bo-lind",
  );
  await expect(boCard.getByText("Opening a pottery shop")).toBeVisible();
  const cyCard = section.locator(".cm-queue-card", { hasText: "Cy Moss" });
  await expect(cyCard).toContainText("asked to join 💬 General");
  // No profile to open: the name isn't a link.
  await expect(cyCard.getByRole("link")).toHaveCount(0);
  expect(await overflowsSideways(page)).toBe(false);

  await boCard.getByRole("button", { name: "Approve" }).click();
  await expect.poll(() => decided).toEqual(["approve jr_bo"]);
  await expect(boCard).toHaveCount(0);

  // Declining asks first.
  await cyCard.getByRole("button", { name: "Decline" }).click();
  const confirm = cyCard.getByRole("group", {
    name: "Decline Cy Moss? They're told, and can ask again in a week.",
  });
  await confirm.getByRole("button", { name: "Decline" }).click();
  await expect.poll(() => decided).toEqual(["approve jr_bo", "decline jr_cy"]);
  await expect(
    page.getByText(
      /Nothing waiting\. Reports, held posts, requests to join and reported messages/,
    ),
  ).toBeVisible();
});

test("a member filters the directory by a profile field's answer", async ({
  page,
}) => {
  const stage: ProfileField = {
    id: "f_stage",
    label: "Stage",
    kind: "choice",
    options: ["Idea", "Selling"],
    private: false,
    position: 0,
  };
  const asked: string[] = [];
  const everyone: CommunityDirectory["members"] = [
    {
      id: "u_ana",
      name: "Ana Reyes",
      image: null,
      path: null,
      level: 3,
      location: "",
      bio: "",
      joinedAt: "2026-03-02T10:00:00.000Z",
      role: "member",
      posts: [],
      fields: [
        { id: "f_stage", label: "Stage", kind: "choice", value: "Selling" },
        {
          id: "f_shop",
          label: "Shop",
          kind: "link",
          value: "https://ana.example/shop",
        },
      ],
    },
    {
      id: "u_lin",
      name: "Lin Varga",
      image: null,
      path: null,
      level: 2,
      location: "",
      bio: "",
      joinedAt: "2026-11-30T10:00:00.000Z",
      role: "member",
      posts: [],
      fields: [
        { id: "f_stage", label: "Stage", kind: "choice", value: "Idea" },
      ],
    },
  ];
  await stubSite(page, bo, (path, _route, url) => {
    if (path === "") return overview(null);
    if (path === "/directory") {
      asked.push(url.search);
      const wanted = url.searchParams.getAll("field");
      const members = everyone.filter((member) =>
        wanted.every((filter) =>
          member.fields.some(
            (field) => `${field.id}:${field.value}` === filter,
          ),
        ),
      );
      return {
        members,
        fields: [stage],
        total: members.length,
        page: 1,
        pages: 1,
      } satisfies CommunityDirectory;
    }
  });

  await page.goto(`${base}/members`);
  const ana = page.locator(".cm-member", { hasText: "Ana Reyes" });
  await expect(ana.locator(".cm-member-fields")).toContainText("Selling");
  // A link field opens the member's address, safely.
  const shop = ana.getByRole("link", { name: /ana\.example/ });
  await expect(shop).toHaveAttribute("href", "https://ana.example/shop");
  await expect(shop).toHaveAttribute("rel", /nofollow/);

  const filters = page.getByRole("form", { name: "Find members" });
  await filters.getByLabel("Stage").selectOption("Selling");
  await expect(page).toHaveURL(
    /\/community\/members\?field=f_stage%3ASelling$/,
  );
  await expect(page.locator(".cm-member")).toHaveCount(1);
  await expect(page.locator(".cm-member")).toContainText("Ana Reyes");
  await page.reload();
  await expect(filters.getByLabel("Stage")).toHaveValue("Selling");
  await filters.getByLabel("Stage").selectOption("");
  await expect(page).toHaveURL(/\/community\/members$/);
  await expect(page.locator(".cm-member")).toHaveCount(2);
  expect(asked).toContain("?field=f_stage%3ASelling");
  expect(await overflowsSideways(page)).toBe(false);
});

/* Admin → Community ---------------------------------------------------------- */

test("an admin asks a question before people join, and adds a profile field", async ({
  page,
}) => {
  let settings: CommunitySettings = {
    path: base,
    escalateHours: 24,
    holdFirstPosts: false,
    join: { on: false, questions: [] },
  };
  const savedJoins: JoinSettings[] = [];
  let fields: ProfileField[] = [];
  const created: ProfileFieldInput[] = [];
  const data = (): AdminCommunity => ({
    settings,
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
    reports: { open: 0, escalated: 0, held: 0, joins: 2 },
  });
  await stubShell(page);
  await page
    .context()
    .route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: session(admin) }),
  );
  await page.route("**/api/admin/community", (route) =>
    route.fulfill({ json: data() }),
  );
  await page.route("**/api/admin/community/settings", (route) => {
    const input = route.request().postDataJSON() as { join: JoinSettings };
    savedJoins.push(input.join);
    settings = { ...settings, join: input.join };
    return route.fulfill({ json: settings });
  });
  await page.route("**/api/admin/community/events", (route) =>
    route.fulfill({
      json: { events: [], hosts: [], courses: [], timeZone: "Europe/London" },
    }),
  );
  await page.route("**/api/admin/community/levels", (route) =>
    route.fulfill({ json: defaultCommunityLevels }),
  );
  await page.route("**/api/admin/members/profile-fields", (route) => {
    if (route.request().method() === "POST") {
      const input = route.request().postDataJSON() as ProfileFieldInput;
      created.push(input);
      const field: ProfileField = {
        id: `f_${fields.length + 1}`,
        label: input.label,
        kind: input.kind,
        options: input.options ?? [],
        private: input.private ?? false,
        position: fields.length,
      };
      fields = [...fields, field];
      return route.fulfill({ status: 201, json: field });
    }
    return route.fulfill({ json: { fields } });
  });

  await page.goto("/admin/community#joining");
  const joining = page.locator("#joining");
  await expect(joining.getByText("2 requests waiting")).toBeVisible();
  await expect(
    joining.getByRole("link", { name: "Open the moderation queue" }),
  ).toHaveAttribute("href", `${base}/moderation`);

  await joining
    .getByRole("switch", { name: /Approve new members first/ })
    .click();
  await joining.getByRole("button", { name: "Add a question" }).click();
  // A question just added waits to be written without a complaint; saved
  // blank, it says what's missing and nothing's saved.
  await expect(joining.getByRole("alert")).toHaveCount(0);
  await joining.getByRole("button", { name: "Save" }).click();
  await expect(joining.getByRole("alert")).toHaveText(
    "Question 1: Write the question",
  );
  expect(savedJoins).toEqual([]);
  await joining
    .getByLabel("Question 1", { exact: true })
    .fill("What do you sell?");
  await expect(joining.getByRole("alert")).toHaveCount(0);
  // Put right, the next thing missing waits for Save again.
  await joining.getByLabel("Answer", { exact: true }).click();
  await page
    .getByRole("option", { name: "One of a list", exact: true })
    .click();
  await joining.getByLabel("Answers to choose from").fill("Prints");
  await expect(joining.getByRole("alert")).toHaveCount(0);
  await joining.getByRole("button", { name: "Save" }).click();
  await expect(joining.getByRole("alert")).toContainText(
    "Give at least two answers to choose from",
  );
  expect(savedJoins).toEqual([]);
  await joining.getByLabel("Answers to choose from").fill("Prints\n\nCeramics");
  await joining.getByRole("button", { name: "Save" }).click();
  await expect.poll(() => savedJoins.length).toBe(1);
  expect(savedJoins[0]).toMatchObject({
    on: true,
    questions: [
      {
        label: "What do you sell?",
        kind: "choice",
        options: ["Prints", "Ceramics"],
        required: true,
      },
    ],
  });
  await expect(joining.getByRole("button", { name: "Save" })).toBeDisabled();

  // A profile field: one of a list, shown in the directory.
  const card = page.locator("#profile-fields");
  await expect(card.getByText("No fields yet.")).toBeVisible();
  await card.getByRole("button", { name: "Add a field" }).click();
  const dialog = page.getByRole("dialog", { name: "New field" });
  await dialog.getByLabel("Name").fill("Stage");
  await dialog.getByLabel("Answer").click();
  await page
    .getByRole("option", { name: "One of a list", exact: true })
    .click();
  await dialog.getByRole("button", { name: "Add field" }).click();
  await expect(dialog.getByRole("alert")).toHaveText(
    "Give at least two answers to choose from",
  );
  expect(created).toEqual([]);
  await dialog.getByLabel("Answers to choose from").fill("Idea\nSelling");
  await dialog.getByRole("button", { name: "Add field" }).click();
  await expect(dialog).toHaveCount(0);
  expect(created).toEqual([
    {
      label: "Stage",
      kind: "choice",
      options: ["Idea", "Selling"],
      private: false,
    },
  ]);
  await expect(card.getByText("Idea · Selling")).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);
});
