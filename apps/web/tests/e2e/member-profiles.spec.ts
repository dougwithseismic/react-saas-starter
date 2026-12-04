import { expect, type Page, test } from "@playwright/test";
import {
  type AdminProfile,
  type MembersHome,
  type MembersHomeSite,
  type MyProfile,
  memberProfilePageSlug,
  membersHomePageSlug,
  type ProfileView,
  type SitePage,
  siteTemplate,
  templateContent,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Member profiles (PRD 101, part A2), against a stubbed API. A member fills
// in their profile on their home (checked before it's sent), adds a photo
// once it's saved and opens their page; a member's page shows the profile,
// kept out of search engines, and nothing spills sideways on a phone; an
// old handle moves to the new one; a visitor who can't see a profile is
// asked to sign in; an admin changes and resets one in Admin → Users, and a
// read-only account sees it masked. Who sees what, handles and the photo's
// privacy are tested against a database in apps/server.
const now = "2026-12-03T09:00:00.000Z";
// A 1×1 PNG, for the photo.
const pixel = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

const fromTemplate = (slug: string) => {
  const page = siteTemplate.find((entry) => entry.slug === slug);
  if (!page) throw new Error(`No template page ${slug}`);
  return {
    slug: page.slug,
    title: page.title,
    description: page.description,
    content: templateContent(page),
    publishedAt: now,
  };
};
const membersPage: SitePage = {
  page: fromTemplate(membersHomePageSlug),
  header: null,
  footer: null,
  path: "/home",
};
const profilePage = (handle: string): SitePage => ({
  page: fromTemplate(memberProfilePageSlug),
  header: null,
  footer: null,
  memberProfile: { handle },
  path: `/members/${handle}`,
});

const home: MembersHome = {
  path: "/home",
  member: { name: "Sam Rivera", email: "sam@example.com" },
  continue: null,
  courses: [],
  included: [],
  downloads: [],
  membership: null,
  orders: [],
  email: {
    address: "sam@example.com",
    verified: true,
    status: null,
    topics: null,
    available: [],
  },
  offers: { courses: [], products: [], newsletter: false },
};

const unsaved: MyProfile = {
  saved: false,
  handle: "sam-rivera",
  displayName: "Sam Rivera",
  ownDisplayName: "",
  accountName: "Sam Rivera",
  avatar: null,
  bio: "",
  location: "",
  links: [],
  visibility: "members",
  memberSince: "2026-08-01T09:00:00.000Z",
  handleFreeAt: null,
  readOnly: false,
  fields: [],
  fieldDefinitions: [],
  answers: {},
};

// Long enough to spill sideways if anything doesn't wrap.
const longWord = "Supercalifragilisticexpialidocious".repeat(3);
const view: ProfileView = {
  kind: "profile",
  profile: {
    handle: "sam-rivera",
    displayName: `Sam ${longWord}`,
    avatar: null,
    bio: `Designer by day.\n\nAsk me about ${longWord}.`,
    location: "Lisbon",
    links: [
      { label: "Portfolio", url: "https://sam.example/work" },
      { label: "", url: `https://example.com/${longWord}` },
    ],
    memberSince: "2026-08-01T09:00:00.000Z",
    fields: [],
  },
  visibility: "members",
  mine: false,
  manage: null,
};

const session = (role: string) => ({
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
    name: "Sam Rivera",
    email: "sam@example.com",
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

/** The site, the pages API and the session, stubbed. */
async function site(page: Page, { role }: { role: string | null }) {
  await stubShell(page);
  await page
    .context()
    .route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    role
      ? route.fulfill({ json: session(role) })
      : route.fulfill({ contentType: "application/json", body: "null" }),
  );
  const settings: MembersHomeSite = {
    path: "/home",
    landing: "home",
    ready: true,
  };
  await page.route("**/api/site/members-home", (route) =>
    route.fulfill({ json: settings }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) => {
      const path = new URL(route.request().url()).searchParams.get("path");
      const handle = /^\/members\/([a-z0-9-]+)$/.exec(path ?? "")?.[1];
      return route.fulfill({
        json:
          path === "/home"
            ? membersPage
            : handle
              ? profilePage(handle)
              : { error: { code: "NOT_FOUND", message: "Not found" } },
        status: path === "/home" || handle ? 200 : 404,
      });
    },
  );
  await page.route("**/api/members/home", (route) =>
    role
      ? route.fulfill({ json: home })
      : route.fulfill({
          status: 401,
          json: { error: { code: "UNAUTHORIZED", message: "Sign in" } },
        }),
  );
}

test("a member fills in their profile on their home, adds a photo and opens their page", async ({
  page,
}) => {
  await site(page, { role: "user" });
  let profile = unsaved;
  const saves: unknown[] = [];
  const photos: string[] = [];
  await page.route("**/api/members/profile", (route) => {
    if (route.request().method() === "PUT") {
      const input = route.request().postDataJSON();
      saves.push(input);
      profile = {
        ...profile,
        ...input,
        saved: true,
        ownDisplayName: input.displayName,
        displayName: input.displayName || profile.accountName,
      };
    }
    return route.fulfill({ json: profile });
  });
  await page.route("**/api/members/profile/avatar", (route) => {
    photos.push(route.request().headers()["content-type"] ?? "");
    profile = { ...profile, avatar: "/e2e/avatar.png" };
    return route.fulfill({ json: profile });
  });
  await page.route("**/e2e/avatar.png", (route) =>
    route.fulfill({ contentType: "image/png", body: pixel }),
  );
  await page.route(
    (url) => url.pathname === "/api/members/profiles/sam-rivera",
    (route) =>
      route.fulfill({
        json: {
          ...view,
          profile: { ...view.profile, displayName: "Sam R." },
          mine: true,
          visibility: "public",
        } satisfies ProfileView,
      }),
  );

  await page.goto("/home");
  await expect(
    page.getByRole("heading", { name: "Profile", level: 2 }),
  ).toBeVisible();
  // A photo waits for the first save.
  await expect(
    page.getByRole("button", { name: "Add a photo" }),
  ).toBeDisabled();
  await expect(
    page.getByText("Save your profile first, then add a photo."),
  ).toBeVisible();
  await expect(page.getByLabel("Display name")).toHaveAttribute(
    "placeholder",
    "Sam Rivera",
  );

  await page.getByLabel("Display name").fill("Sam R.");
  await expect(page.getByLabel("Handle")).toHaveValue("sam-rivera");
  await page.getByLabel("Bio").fill("Designer by day.");
  await expect(page.getByText("16/300")).toBeVisible();
  await page.getByLabel("Location").fill("Lisbon");
  await page.getByRole("button", { name: "Add a link" }).click();
  await page.getByLabel("Link 1 label").fill("Portfolio");
  await page.getByLabel("Link 1 address").fill("http://sam.example");
  await page.getByRole("radio", { name: "Public" }).check();
  await expect(
    page.getByText("Anyone with the link sees your page."),
  ).toBeVisible();

  // Checked before it's sent.
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Links: Use an https:// address",
  );
  expect(saves).toEqual([]);

  await page.getByLabel("Link 1 address").fill("https://sam.example/work");
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Saved" }),
  ).toBeVisible();
  expect(saves).toEqual([
    {
      handle: "sam-rivera",
      displayName: "Sam R.",
      bio: "Designer by day.",
      location: "Lisbon",
      links: [{ label: "Portfolio", url: "https://sam.example/work" }],
      visibility: "public",
    },
  ]);

  // Now a photo: shrunk in the browser and sent as the body.
  const add = page.getByRole("button", { name: "Add a photo" });
  await expect(add).toBeEnabled();
  await page.getByLabel("Choose a photo").setInputFiles({
    name: "me.png",
    mimeType: "image/png",
    buffer: pixel,
  });
  await expect.poll(() => photos).toEqual(["application/octet-stream"]);
  await expect(
    page.getByRole("button", { name: "Change photo" }),
  ).toBeVisible();
  await expect(
    page.locator('img.mp-avatar[src="/e2e/avatar.png"]'),
  ).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);

  const open = page.getByRole("link", { name: "View your page" });
  await expect(open).toHaveAttribute("href", "/members/sam-rivera");
  await open.click();
  await expect(page).toHaveURL(/\/members\/sam-rivera$/);
  await expect(
    page.getByRole("heading", { name: "Sam R.", level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByText(/Anyone with the link sees your page/),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Edit your profile" }),
  ).toHaveAttribute("href", "/home");
});

test("a member's page shows the profile, kept out of search engines, without spilling sideways", async ({
  page,
}) => {
  await site(page, { role: "user" });
  await page.route(
    (url) => url.pathname === "/api/members/profiles/sam-rivera",
    (route) => route.fulfill({ json: view }),
  );
  await page.goto("/members/sam-rivera");
  await expect(
    page.getByRole("heading", { name: /^Sam Super/, level: 1 }),
  ).toBeVisible();
  await expect(page.getByText("@sam-rivera")).toBeVisible();
  await expect(page.getByText("Lisbon")).toBeVisible();
  await expect(page.getByText("Member since August 2026")).toBeVisible();
  await expect(page.getByText("Designer by day.")).toBeVisible();
  const portfolio = page.getByRole("link", { name: "Portfolio" });
  await expect(portfolio).toHaveAttribute("href", "https://sam.example/work");
  await expect(portfolio).toHaveAttribute("target", "_blank");
  await expect(portfolio).toHaveAttribute("rel", /nofollow/);
  await expect(portfolio).toHaveAttribute("rel", /ugc/);
  // A link without a label shows its site.
  await expect(page.getByRole("link", { name: "example.com" })).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    /noindex/,
  );
  // Not theirs, not an admin: no edit or manage links.
  await expect(
    page.getByRole("link", { name: "Edit your profile" }),
  ).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Open in Admin" })).toHaveCount(
    0,
  );
  expect(await overflowsSideways(page)).toBe(false);
});

test("an old handle moves to the new one, and a profile a visitor can't see asks them to sign in", async ({
  page,
}) => {
  await site(page, { role: null });
  await page.route(
    (url) => url.pathname === "/api/members/profiles/sam-old",
    (route) =>
      route.fulfill({
        json: { kind: "moved", handle: "sam-rivera" } satisfies ProfileView,
      }),
  );
  await page.route(
    (url) => url.pathname === "/api/members/profiles/sam-rivera",
    (route) => route.fulfill({ json: { ...view, visibility: "public" } }),
  );
  await page.route(
    (url) => url.pathname === "/api/members/profiles/hidden-one",
    (route) =>
      route.fulfill({
        status: 404,
        json: {
          error: {
            code: "NOT_FOUND",
            message: "There's no profile here you can see",
          },
        },
      }),
  );
  await page.goto("/members/sam-old");
  await expect(page).toHaveURL(/\/members\/sam-rivera$/);
  await expect(
    page.getByRole("heading", { name: /^Sam Super/, level: 1 }),
  ).toBeVisible();

  await page.goto("/members/hidden-one");
  await expect(
    page.getByRole("heading", { name: "No profile here", level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Sign in", exact: true }),
  ).toHaveAttribute("href", /redirect=%2Fmembers%2Fhidden-one/);
  expect(await overflowsSideways(page)).toBe(false);
});

/* Admin → Users -------------------------------------------------------- */

const ada = {
  id: "user_ada",
  name: "Ada Lovelace",
  email: "ada@example.com",
  emailVerified: true,
  role: "user",
  banned: false,
  createdAt: now,
  organisations: 0,
};
const adaProfile: AdminProfile = {
  userId: ada.id,
  saved: true,
  handle: "ada-l",
  ownDisplayName: "Ada L.",
  accountName: ada.name,
  bio: "Something that breaks the rules",
  location: "London",
  links: [{ label: "Site", url: "https://ada.example" }],
  avatar: null,
  visibility: "members",
  handleChangedAt: null,
  updatedAt: now,
  fields: [],
  masked: false,
};

async function adminUsers(page: Page, role: "admin" | "viewer") {
  await stubShell(page);
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: session(role) }),
  );
  await page.route("**/api/admin/analytics/first-touch*", (route) =>
    route.fulfill({ json: { firstTouch: null } }),
  );
  await page.route("**/api/admin/users?*", (route) =>
    route.fulfill({
      json: { users: [ada], total: 1, page: 1, pageSize: 50 },
    }),
  );
  await page.route(`**/api/admin/users/${ada.id}`, (route) =>
    route.fulfill({
      json: {
        ...ada,
        memberships: [],
        activeSessions: 0,
        lastSeenAt: now,
        banReason: null,
        banExpires: null,
        twoFactorEnabled: false,
        passkeys: 0,
        sessions: [],
      },
    }),
  );
}

test("an admin changes and resets a member's profile in Admin → Users", async ({
  page,
}) => {
  await adminUsers(page, "admin");
  let profile = adaProfile;
  const patches: unknown[] = [];
  let resets = 0;
  await page.route(`**/api/admin/members/profiles/${ada.id}`, (route) => {
    if (route.request().method() === "PATCH") {
      const input = route.request().postDataJSON();
      patches.push(input);
      profile = { ...profile, ...input };
    }
    return route.fulfill({ json: profile });
  });
  await page.route(`**/api/admin/members/profiles/${ada.id}/reset`, (route) => {
    resets++;
    profile = {
      ...profile,
      handle: "member-a1b2c3",
      ownDisplayName: "",
      bio: "",
      location: "",
      links: [],
    };
    return route.fulfill({ json: profile });
  });

  await page.goto(`/admin/users?selected=${ada.id}`);
  const section = page
    .getByRole("complementary")
    .or(page.getByRole("dialog"))
    .filter({ hasText: "Profile" })
    .first();
  await expect(section.getByRole("link", { name: /@ada-l/ })).toHaveAttribute(
    "href",
    "/members/ada-l",
  );
  await expect(
    section.getByText("Something that breaks the rules"),
  ).toBeVisible();

  await section.getByRole("button", { name: "Change…" }).click();
  const dialog = page.getByRole("dialog", {
    name: /Change Ada Lovelace's profile/,
  });
  await dialog.getByLabel("Bio").fill("");
  await dialog
    .getByRole("button", { name: "Take off https://ada.example" })
    .click();
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden();
  // Only what changed is sent, so the audit log names just that.
  expect(patches).toEqual([{ bio: "", links: [] }]);

  await section.getByRole("button", { name: "Reset…" }).click();
  await page.getByRole("button", { name: "Reset profile" }).click();
  await expect.poll(() => resets).toBe(1);
  await expect(
    section.getByRole("link", { name: /@member-a1b2c3/ }),
  ).toBeVisible();
});

test("a read-only account sees a member's profile masked, with nothing to change", async ({
  page,
}) => {
  await adminUsers(page, "viewer");
  await page.route(`**/api/admin/members/profiles/${ada.id}`, (route) =>
    route.fulfill({
      // As the server masks a real member (PRD 114).
      json: {
        ...adaProfile,
        handle: "a•••",
        ownDisplayName: "A. L.",
        accountName: "A. L.",
        bio: "",
        location: "",
        links: [],
        avatar: null,
        masked: true,
      } satisfies AdminProfile,
    }),
  );
  await page.goto(`/admin/users?selected=${ada.id}`);
  // The handle reads by its first letter, with no page to open.
  await expect(page.getByText("@a•••")).toBeVisible();
  await expect(page.getByRole("link", { name: "@a•••" })).toHaveCount(0);
  await expect(
    page.getByText(
      "Read-only accounts see a real member's profile masked: the names by their initials, and not the bio, location, links or photo.",
    ),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Change…" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Reset…" })).toHaveCount(0);
});
