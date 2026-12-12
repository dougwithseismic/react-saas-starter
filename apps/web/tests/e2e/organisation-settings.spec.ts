import { expect, type Page, test } from "@playwright/test";
import { organisationTab, stubShell } from "./shell";

// Organisation settings (PRD 90). The API is stubbed: these runs prove the
// screens. Better Auth's organisation endpoints, the logo upload and the
// audit records are tested against Postgres in apps/server.
const now = new Date().toISOString();
const acme = { id: "org_acme", name: "Acme", slug: "acme" };
const globex = { id: "org_globex", name: "Globex", slug: "globex" };
const person = (id: string, name: string, email: string, role = "user") => ({
  id,
  name,
  email,
  emailVerified: true,
  image: null,
  role,
  onboardedAt: "2026-01-01T00:00:00.000Z",
  createdAt: now,
  updatedAt: now,
});
const owner = person("user_owner", "Olivia Hart", "olivia@acme.com");
const admin = person("user_admin", "Adam Price", "adam@acme.com");
const member = person("user_member", "Mia Chen", "mia@acme.com");
const viewer = person("user_viewer", "Demo Viewer", "demo@acme.com", "viewer");
type Person = typeof owner;
type Organisation = { id: string; name: string; slug: string };
const membership = (org: Organisation, who: Person, role: string) => ({
  id: `member_${who.id}_${org.id}`,
  organizationId: org.id,
  userId: who.id,
  role,
  createdAt: "2026-03-14T00:00:00.000Z",
  user: who,
});

type World = {
  user: Person;
  active: string | null;
  organisations: Organisation[];
  members: Record<string, ReturnType<typeof membership>[]>;
  invitations: Record<string, Record<string, unknown>[]>;
  incoming: Record<string, unknown>[];
  setActive: string[];
};

const runtimeErrors = new WeakMap<Page, string[]>();
test.afterEach(async ({ page }) => {
  expect(runtimeErrors.get(page) ?? []).toEqual([]);
});
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  runtimeErrors.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    const text = message.text();
    // WebKit reports a fetch cut short by page.goto as an access-control
    // failure; it isn't one, and the app never sees it.
    if (
      message.type() === "error" &&
      !text.startsWith("Failed to load resource:") &&
      !text.endsWith("due to access control checks.")
    )
      errors.push(text);
  });
});

/** Signs `user` in to a stubbed Better Auth that remembers changes. */
async function signIn(page: Page, world: Partial<World> & { user: Person }) {
  const state: World = {
    active: null,
    organisations: [],
    members: {},
    invitations: {},
    incoming: [],
    setActive: [],
    ...world,
  };
  await stubShell(page);
  const listed = () =>
    state.organisations.map((org) => ({
      ...org,
      logo: null,
      metadata: null,
      createdAt: "2026-01-01T00:00:00.000Z",
    }));
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({
      json: {
        session: {
          id: "session_e2e",
          userId: state.user.id,
          activeOrganizationId: state.active,
          expiresAt: "2027-01-01T00:00:00.000Z",
          createdAt: now,
          updatedAt: now,
        },
        user: state.user,
      },
    }),
  );
  await page.route("**/api/auth/organization/list", (route) =>
    route.fulfill({ json: listed() }),
  );
  await page.route("**/api/auth/organization/list?*", (route) =>
    route.fulfill({ json: listed() }),
  );
  await page.route(
    "**/api/auth/organization/get-full-organization*",
    (route) => {
      const id =
        new URL(route.request().url()).searchParams.get("organizationId") ??
        state.active;
      const org = state.organisations.find((each) => each.id === id);
      return route.fulfill({
        json: org
          ? {
              ...org,
              logo: null,
              metadata: null,
              createdAt: "2026-01-01T00:00:00.000Z",
              members: state.members[org.id] ?? [],
              invitations: state.invitations[org.id] ?? [],
            }
          : null,
      });
    },
  );
  await page.route("**/api/auth/organization/set-active", (route) => {
    const { organizationId } = route.request().postDataJSON();
    state.active = organizationId;
    state.setActive.push(organizationId);
    return route.fulfill({
      json: state.organisations.find((org) => org.id === organizationId),
    });
  });
  await page.route("**/api/auth/organization/list-user-invitations*", (route) =>
    route.fulfill({ json: state.incoming }),
  );
  await page.route("**/api/auth/list-sessions*", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route("**/api/organizations/*/billing", (route) =>
    route.fulfill({ status: 404, json: {} }),
  );
  // An owner's Export card (PRD 71), with nothing asked for yet.
  await page.route("**/api/organizations/*/data-export", (route) =>
    route.fulfill({ json: { export: null, remaining: 3, emails: false } }),
  );
  return state;
}

const team = () => ({
  [acme.id]: [
    membership(acme, owner, "owner"),
    membership(acme, admin, "admin"),
    membership(acme, member, "member"),
  ],
});

test("each tab has its own address and the header names the organisation", async ({
  page,
}) => {
  await signIn(page, {
    user: owner,
    active: acme.id,
    organisations: [acme],
    members: team(),
  });
  await page.goto("/organisation");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Acme");
  await expect(page.getByText("3 members")).toBeVisible();
  const tabs = page
    .getByRole("navigation", { name: "Organisation settings" })
    .getByRole("link");
  await expect(tabs).toHaveText([
    "General",
    "Members",
    "Billing",
    "Single sign-on",
    "Audit log",
    "API & Webhooks",
  ]);
  await expect(organisationTab(page, "General")).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(page.getByLabel("Organisation name")).toHaveValue("Acme");
  // No create form or picker of other organisations on the page.
  await expect(
    page.getByRole("main").getByText("Create organisation"),
  ).toHaveCount(0);

  for (const [label, path] of [
    ["Members", "/organisation/members"],
    ["Billing", "/organisation/billing"],
    ["Single sign-on", "/organisation/sso"],
    ["Audit log", "/organisation/audit"],
    ["General", "/organisation"],
  ] as const) {
    await organisationTab(page, label).click();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(organisationTab(page, label)).toHaveAttribute(
      "aria-current",
      "page",
    );
  }
  // The tabs scroll inside their own row; the page never scrolls sideways.
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test("a plain member sees General and Members, read-only", async ({ page }) => {
  await signIn(page, {
    user: member,
    active: acme.id,
    organisations: [acme],
    members: team(),
  });
  await page.goto("/organisation");
  const tabs = page
    .getByRole("navigation", { name: "Organisation settings" })
    .getByRole("link");
  await expect(tabs).toHaveText(["General", "Members"]);
  await expect(page.getByLabel("Organisation name")).toBeDisabled();
  await expect(page.getByRole("button", { name: "Save" })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: /Delete organisation/ }),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Leave/ })).toBeEnabled();
  await organisationTab(page, "Members").click();
  await expect(page.getByLabel("Email addresses")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Remove" })).toHaveCount(0);
  await expect(page.getByRole("main").getByText("Mia Chen")).toBeVisible();
});

test("old organisation links land on the matching tab", async ({ page }) => {
  const state = await signIn(page, {
    user: admin,
    active: acme.id,
    organisations: [acme, globex],
    members: {
      ...team(),
      [globex.id]: [membership(globex, admin, "owner")],
    },
  });
  // Another of your organisations becomes the active one first.
  await page.goto(`/organisations/${globex.id}/billing?checkout=cancelled`);
  await expect(page).toHaveURL(/\/organisation\/billing\?checkout=cancelled$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Globex");
  expect(state.setActive).toEqual([globex.id]);
  await expect(page.getByText("Switched to Globex")).toBeVisible();

  // Each page draws before the next goto: leaving one while its lazy
  // modules still load makes WebKit fail the import, which logs an error.
  await page.goto(`/organisations/${globex.id}/audit`);
  await expect(page).toHaveURL(/\/organisation\/audit$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Globex");
  await page.goto(`/organisations?organisationId=${globex.id}`);
  await expect(page).toHaveURL(/\/organisation$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Globex");
  expect(state.setActive).toEqual([globex.id]);

  // One you're not in says so, with the way back to your own.
  await page.goto("/organisations/org_elsewhere/sso");
  await expect(
    page.getByRole("heading", { name: "You're not in that organisation" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Open your organisation" }).click();
  await expect(page).toHaveURL(/\/organisation$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Globex");
});

test("an admin invites several people at once, with problems named per address", async ({
  page,
}) => {
  const state = await signIn(page, {
    user: admin,
    active: acme.id,
    organisations: [acme],
    members: team(),
  });
  const sent: { email: string; role: string }[] = [];
  await page.route("**/api/auth/organization/invite-member", (route) => {
    const body = route.request().postDataJSON();
    if (body.email === "grace@example.com")
      return route.fulfill({
        status: 403,
        json: {
          code: "YOU_ARE_NOT_ALLOWED_TO_INVITE_USER_WITH_THIS_ROLE",
          message: "You are not allowed to invite a user with this role",
        },
      });
    sent.push({ email: body.email, role: body.role });
    const invitation = {
      id: `inv_${sent.length}`,
      organizationId: acme.id,
      email: body.email,
      role: body.role,
      status: "pending",
      inviterId: admin.id,
      expiresAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
      createdAt: now,
    };
    state.invitations[acme.id] = [
      ...(state.invitations[acme.id] ?? []),
      invitation,
    ];
    return route.fulfill({ json: invitation });
  });
  await page.goto("/organisation/members#invite");
  const field = page.getByLabel("Email addresses");
  await expect(field).toBeFocused();
  await field.fill(
    "ada@example.com, not-an-email\ngrace@example.com mia@acme.com ADA@example.com",
  );
  await expect(
    page.getByText("This isn't an email address: not-an-email."),
  ).toBeVisible();
  await expect(
    page.getByText("Already in the organisation, so skipped: mia@acme.com."),
  ).toBeVisible();
  await expect(
    page.getByText("Listed twice, invited once: ada@example.com."),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Send 2 invitations" }),
  ).toBeDisabled();
  await field.fill(
    "ada@example.com, grace@example.com mia@acme.com ADA@example.com",
  );
  // Admins can't make owners, so the choice isn't offered.
  await expect(page.getByRole("radio", { name: /Owner/ })).toHaveCount(0);
  await page.getByRole("radio", { name: /Admin/ }).click();
  await page.getByRole("button", { name: "Send 2 invitations" }).click();

  const alert = page
    .getByRole("alert")
    .filter({ hasText: "1 invitation wasn't sent" });
  await expect(alert).toContainText(
    "grace@example.com: Only owners can invite someone as an owner.",
  );
  expect(sent).toEqual([{ email: "ada@example.com", role: "admin" }]);
  await expect(field).toHaveValue("grace@example.com");
  await expect(page.getByText("Invited ada@example.com")).toBeVisible();
  // The pending list shows the new invitation at once.
  const pending = page.locator("[data-slot=card]").filter({
    has: page.getByRole("heading", { name: "Pending invitations" }),
  });
  await expect(pending).toContainText("ada@example.com");
  await expect(pending).toContainText("Admin · invited by Adam Price");
  await expect(
    pending.getByRole("button", {
      name: "Copy the invitation link for ada@example.com",
    }),
  ).toBeVisible();
});

test("joining from the switcher opens the organisation", async ({
  page,
  isMobile,
}) => {
  const invitation = {
    id: "inv_globex",
    organizationId: globex.id,
    organizationName: "Globex",
    email: owner.email,
    role: "admin",
    status: "pending",
    inviterId: "user_someone",
    expiresAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
    createdAt: now,
  };
  const state = await signIn(page, {
    user: owner,
    active: acme.id,
    organisations: [acme],
    members: { ...team(), [globex.id]: [membership(globex, owner, "admin")] },
    incoming: [invitation],
  });
  await page.route("**/api/auth/organization/accept-invitation", (route) => {
    state.organisations.push(globex);
    state.active = globex.id;
    state.incoming = [];
    return route.fulfill({
      json: { invitation: { ...invitation, status: "accepted" } },
    });
  });
  await page.goto("/dashboard");
  // The dashboard shows it too, until acted on.
  await expect(
    page.getByRole("heading", { name: "You're invited to an organisation" }),
  ).toBeVisible();
  if (isMobile)
    await page.getByRole("button", { name: "Open navigation" }).click();
  await page
    .getByRole("complementary", { name: "Sidebar" })
    .getByRole("button", { name: /Acme.*1 invitation/ })
    .click();
  await page.getByRole("menuitem", { name: "Join Globex" }).click();
  await expect(page).toHaveURL(/\/organisation$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Globex");
  await expect(page.getByText("You joined Globex")).toBeVisible();
  await page.goto("/dashboard");
  await expect(page.getByText(/You're invited to/)).toHaveCount(0);
});

/** Switches organisation from the sidebar's menu, as someone would. */
async function switchTo(
  page: Page,
  isMobile: boolean,
  from: string,
  to: string,
) {
  if (isMobile)
    await page.getByRole("button", { name: "Open navigation" }).click();
  await page
    .getByRole("complementary", { name: "Sidebar" })
    .getByRole("button", { name: new RegExp(`\\b${from}\\b`) })
    .click();
  await page.getByRole("menuitem", { name: to }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(to);
  if (isMobile) await page.keyboard.press("Escape");
}

test("switching organisation starts every tab afresh", async ({
  page,
  isMobile,
}) => {
  await signIn(page, {
    user: owner,
    active: acme.id,
    organisations: [acme, globex],
    members: { ...team(), [globex.id]: [membership(globex, owner, "owner")] },
  });
  await page.goto("/organisation");
  const name = page.getByLabel("Organisation name");
  await expect(name).toHaveValue("Acme");
  await name.fill("Acme Holdings");
  await switchTo(page, isMobile, "Acme", "Globex");
  await expect(name).toHaveValue("Globex");
  // Nothing typed for Acme comes back, or goes to Globex.
  await switchTo(page, isMobile, "Globex", "Acme");
  await expect(name).toHaveValue("Acme");

  await organisationTab(page, "Members").click();
  const invite = page.getByLabel("Email addresses");
  await invite.fill("ada@example.com, grace@example.com");
  await switchTo(page, isMobile, "Acme", "Globex");
  await expect(page).toHaveURL(/\/organisation\/members$/);
  await expect(invite).toHaveValue("");
});

test("a link to one of your organisations that won't open says why, with a retry", async ({
  page,
}) => {
  const state = await signIn(page, {
    user: admin,
    active: acme.id,
    organisations: [acme, globex],
    members: { ...team(), [globex.id]: [membership(globex, admin, "owner")] },
  });
  let refused = 0;
  await page.route("**/api/auth/organization/set-active", (route) => {
    if (refused > 0) return route.fallback();
    refused += 1;
    return route.fulfill({
      status: 500,
      json: { message: "The server had a problem. Try again in a moment." },
    });
  });
  await page.goto(`/organisation/billing?organisationId=${globex.id}`);
  await expect(
    page.getByRole("heading", { name: "Couldn't open Globex" }),
  ).toBeVisible();
  await expect(
    page.getByText("The server had a problem. Try again in a moment."),
  ).toBeVisible();
  // Not the page for organisations you aren't in.
  await expect(page.getByText("You're not in that organisation")).toHaveCount(
    0,
  );
  expect(state.setActive).toEqual([]);

  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page).toHaveURL(/\/organisation\/billing$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Globex");
  expect(state.setActive).toEqual([globex.id]);
});

test("a transfer that stops halfway says where it stands", async ({ page }) => {
  const state = await signIn(page, {
    user: owner,
    active: acme.id,
    organisations: [acme],
    members: team(),
  });
  const changes: { memberId: string; role: string }[] = [];
  await page.route("**/api/auth/organization/update-member-role", (route) => {
    const { memberId, role } = route.request().postDataJSON();
    changes.push({ memberId, role });
    if (memberId === `member_${owner.id}_${acme.id}`)
      return route.fulfill({
        status: 500,
        json: { message: "The server had a problem." },
      });
    state.members[acme.id] = (state.members[acme.id] ?? []).map((each) =>
      each.id === memberId ? { ...each, role } : each,
    );
    return route.fulfill({ json: { id: memberId, role } });
  });
  await page.goto("/organisation");
  await page.getByRole("button", { name: "Transfer ownership" }).click();
  await page.getByRole("button", { name: "Make Adam Price the owner" }).click();
  await expect(
    page.getByText(
      "Adam Price is now an owner; you're still one too. Change your own role on Members.",
    ),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(changes).toEqual([
    { memberId: `member_${admin.id}_${acme.id}`, role: "owner" },
    { memberId: `member_${owner.id}_${acme.id}`, role: "admin" },
  ]);
  await page.getByRole("button", { name: "Open Members" }).click();
  await expect(page).toHaveURL(/\/organisation\/members$/);
});

test("someone with no organisation is asked to create one", async ({
  page,
}) => {
  await signIn(page, { user: owner });
  await page.goto("/organisation");
  await expect(
    page.getByRole("heading", { name: "Create your organisation" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Create your organisation" }).click();
  const dialog = page.getByRole("dialog", { name: "Create an organisation" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("Organisation name")).toBeVisible();
});

test("the read-only demo sees every tab, with nothing to change", async ({
  page,
}) => {
  await signIn(page, {
    user: viewer,
    active: acme.id,
    organisations: [acme],
    members: { [acme.id]: [membership(acme, viewer, "owner")] },
  });
  await page.goto("/organisation");
  await expect(
    page.getByText(
      "This is a read-only account: look at anything, but changes won't save.",
    ),
  ).toBeVisible();
  const tabs = page
    .getByRole("navigation", { name: "Organisation settings" })
    .getByRole("link");
  await expect(tabs).toHaveCount(6);
  await expect(page.getByLabel("Organisation name")).toBeDisabled();
  await expect(
    page.getByRole("button", { name: /Delete organisation/ }),
  ).toBeDisabled();
  await organisationTab(page, "Members").click();
  await expect(
    page.getByText("Projects move faster with your team here"),
  ).toBeVisible();
  await expect(page.getByLabel("Email addresses")).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Send invitation" }),
  ).toBeDisabled();
});
