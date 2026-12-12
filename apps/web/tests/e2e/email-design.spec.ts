import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  defaultEmailDesign,
  type EmailCatalog,
  type EmailDesign,
  type EmailDesignSave,
  type EmailDesignState,
  type EmailList,
  type EmailListItem,
  type EmailSavedTemplate,
  type EmailTemplateLibrary,
  emailListBlockedNote,
  emailStarters,
} from "@repo/contracts";
import { stubAccountEmail } from "./account-email-stubs";
import { stubShell } from "./shell";

// Admin → Emails and its Design (PRD 145, part A; PRD 146, part B), against
// a stubbed API. The list groups every email by stream, says who each goes
// to, whether it's on and when it last went, sends a test (or says email
// isn't set up) and opens each where it's edited. Campaigns and Templates
// are views of it, kept in the address with the search and the grid, which
// draws each email. Design refuses a colour that fails contrast, redraws the
// preview as it changes, light or dark, and saves. An admin renames and
// deletes a saved template. The demo login reads only. What the list holds
// is tested against a database in apps/server (email-list.test.ts).
const now = "2026-12-08T10:00:00.000Z";

const catalog: EmailCatalog = {
  emails: [
    {
      id: "account.magicLink",
      stream: "account",
      label: "Sign-in link",
      description: "A link that signs the member in.",
      to: "The member signing in",
      sentBy: "Email me a link, on the sign-in page",
      on: true,
      status: "On",
      edited: true,
      open: {
        to: "/admin/email/templates/magicLink",
        label: "Open the email",
      },
    },
    {
      id: "newsletter.post",
      stream: "newsletter",
      label: "Newsletter post",
      description: "A post sent to your subscribers.",
      to: "Confirmed subscribers",
      sentBy: "Send or schedule, in a post in Admin → Newsletter",
      on: false,
      status: "Off: choose a sending provider in Newsletter → Sending",
      edited: false,
      open: { to: "/admin/newsletter", label: "Open the newsletter" },
    },
    {
      id: "reports.weekly-report",
      stream: "reports",
      label: "Weekly report",
      description: "Visitors, top pages, sign-ups and revenue.",
      to: "The admins the recipe picks",
      sentBy: "The weekly report recipe, on Mondays",
      on: false,
      status: "Off: the recipe is off",
      edited: false,
      open: {
        to: "/admin/automations?recipe=weekly-report",
        label: "Open the recipe",
      },
    },
  ],
};

const fromSite: EmailDesign = {
  ...defaultEmailDesign,
  footer: { postalAddress: "1 Harbour Row", socials: [] },
};
const state: EmailDesignState = {
  design: fromSite,
  fromSite,
  saved: false,
  updatedAt: null,
  updatedBy: null,
};

const row = (
  email: Pick<EmailListItem, "stream" | "ref" | "name" | "to" | "state"> &
    Partial<EmailListItem>,
): EmailListItem => ({
  id: "",
  subject: email.name,
  context: "",
  note: null,
  scheduledAt: null,
  lastSentAt: null,
  logged: true,
  updatedAt: null,
  edited: false,
  results: null,
  ...email,
});
const monthly: EmailSavedTemplate = {
  id: "tpl_monthly",
  name: "Monthly update",
  subject: "What's new this month",
  preheader: "Three changes",
  body: "Hello.\n\n::button[See them](/changelog)",
  design: null,
  updatedBy: "Grace",
  updatedAt: now,
};
const templateRow = (template: EmailSavedTemplate) =>
  row({
    id: `saved:${template.id}`,
    stream: "templates",
    ref: { kind: "saved", templateId: template.id },
    name: template.name,
    subject: template.subject,
    to: "Emails started from it",
    state: "saved",
    logged: false,
    updatedAt: template.updatedAt,
  });
const emails: EmailListItem[] = [
  row({
    id: "account.magicLink",
    stream: "account",
    ref: { kind: "account", emailKind: "magicLink" },
    name: "Sign-in link",
    subject: "Sign in to Acme",
    context: "Email me a link, on the sign-in page",
    to: "The member signing in",
    state: "on",
    logged: false,
    edited: true,
  }),
  row({
    id: "post:post_renewal",
    stream: "newsletter",
    ref: { kind: "post", postId: "post_renewal" },
    name: "Notes from renewal season",
    context: "A post",
    to: "All subscribers",
    state: "draft",
  }),
  row({
    id: "campaign:camp_launch",
    stream: "campaigns",
    ref: { kind: "campaign", campaignId: "camp_launch" },
    name: "Launch week",
    subject: "Ten percent off, this week",
    to: "Trial users",
    state: "sent",
    lastSentAt: "2026-12-06T10:00:00.000Z",
    results: { recipients: 1240, opens: 413, clicks: 24 },
  }),
  row({
    id: "reports.weekly-report",
    stream: "automations",
    ref: { kind: "report", id: "reports.weekly-report" },
    name: "Weekly report",
    context: "The weekly report recipe, on Mondays",
    to: "The admins the recipe picks",
    state: "off",
    note: "The recipe is off",
  }),
  row({
    id: "flow:flow_welcome:step_hello",
    stream: "automations",
    ref: { kind: "flow", flowId: "flow_welcome", stepId: "step_hello" },
    name: "Welcome series, email 1 of 2",
    subject: "Welcome to Acme",
    context: "An automation",
    to: "People who sign up",
    state: "on",
  }),
  row({
    id: "starter:announcement",
    stream: "templates",
    ref: { kind: "starter", key: "announcement" },
    name: "Announcement",
    subject: "Big news from Acme",
    to: "Emails started from it",
    state: "starter",
    logged: false,
  }),
  templateRow(monthly),
];

/** The list as the server has it now, with the saved templates given. */
const listOf = (saved: EmailSavedTemplate[]): EmailList => ({
  emails: [
    ...emails.filter((email) => email.ref.kind !== "saved"),
    ...saved.map(templateRow),
  ],
  morePosts: 0,
});

async function signedIn(page: BrowserPage, role: "admin" | "viewer") {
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
          email: "admin@example.com",
          emailVerified: true,
          onboardedAt: "2026-01-01T00:00:00.000Z",
          role,
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
  await page.route("**/api/admin/email/catalog", (route) =>
    route.fulfill({ json: catalog }),
  );
  await page.route("**/api/admin/email/catalog/*/preview", (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-2);
    const label = catalog.emails.find((email) => email.id === id)?.label;
    return route.fulfill({
      json: { subject: label, html: `<p>Drawn: ${label}</p>`, bytes: 20 },
    });
  });
  await page.route("**/api/admin/email/design", (route) =>
    route.fulfill({ json: state }),
  );
  await page.route("**/api/admin/email/list", (route) =>
    route.fulfill({ json: listOf([monthly]) }),
  );
  await page.route("**/api/admin/email/list/*/preview", (route) => {
    const id = decodeURIComponent(
      new URL(route.request().url()).pathname.split("/").at(-2) ?? "",
    );
    return route.fulfill({
      json: { subject: id, html: `<p>Drawn: ${id}</p>`, bytes: 20 },
    });
  });
  await page.route("**/api/admin/newsletter/sending", (route) =>
    route.fulfill({ status: 404, json: { message: "Not stubbed" } }),
  );
}

/** A row of the list, by the email's name. */
const emailRow = (page: BrowserPage, name: string) =>
  page.locator("tr:has([data-email])").filter({ hasText: name });

test("Admin → Emails lists every email by stream, tests one and opens each where it's edited", async ({
  page,
}) => {
  await signedIn(page, "admin");
  const tests: string[] = [];
  await page.route("**/api/admin/email/catalog/*/test", (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-2) ?? "";
    tests.push(id);
    if (id === "reports.weekly-report")
      return route.fulfill({
        status: 409,
        json: {
          error: {
            code: "REQUEST_ERROR",
            message: "Email isn't set up: the recipe is off",
          },
        },
      });
    return route.fulfill({ json: { to: "admin@example.com" } });
  });
  await page.goto("/admin/email");

  // Grouped by stream, each heading row with its count.
  for (const stream of [
    "account",
    "newsletter",
    "campaigns",
    "automations",
    "templates",
  ])
    await expect(page.locator(`[data-stream=${stream}]`)).toBeVisible();
  // Each group says plainly what it is and when it sends.
  await expect(page.locator("[data-stream=account]")).toContainText(
    "Sent by the product when someone does something: resets a password, signs up, is invited, buys. One person, never marketing.",
  );
  await expect(page.locator("[data-stream=campaigns]")).toContainText(
    "sent when you press Send or at the time you set",
  );
  // No Design button: the styles are in each email's editor (PRD 146).
  await expect(page.locator('a[href="/admin/email/design"]')).toHaveCount(0);
  await expect(page.getByText("Edit the words")).toHaveCount(0);
  await expect(
    page.getByRole("navigation", { name: "Streams" }).getByRole("link"),
  ).toHaveText([
    "All7",
    "Account emails1",
    "Newsletter1",
    "Campaigns1",
    "Automations2",
    "Templates2",
  ]);

  // Who it goes to, whether it's on, and when it last went.
  const signIn = emailRow(page, "Sign-in link");
  await expect(signIn).toContainText("Your words");
  await expect(signIn).toContainText("The member signing in");
  await expect(signIn).toContainText("On");
  await expect(signIn).toContainText("Not tracked");
  const launch = emailRow(page, "Launch week");
  await expect(launch).toContainText("Trial users");
  await expect(launch).toContainText("1,240 people · 413 opened · 24 clicked");
  await expect(emailRow(page, "Weekly report")).toContainText(
    "The recipe is off",
  );

  // A test goes to you alone; one that can't go says why.
  await page.getByRole("button", { name: "More for Sign-in link" }).click();
  await page.getByRole("menuitem", { name: "Send me a test" }).click();
  await expect(
    page.getByText("A test went to admin@example.com"),
  ).toBeVisible();
  await page.getByRole("button", { name: "More for Weekly report" }).click();
  await page.getByRole("menuitem", { name: "Send me a test" }).click();
  await expect(page.getByText(/^Email isn't set up/)).toBeVisible();
  expect(tests).toEqual(["account.magicLink", "reports.weekly-report"]);

  // A stream folds away; a search finds across them.
  await page.locator("[data-stream=account]").click();
  await expect(signIn).toHaveCount(0);
  await page.getByLabel("Search emails").fill("trial");
  await expect(page).toHaveURL(/[?&]q=trial/);
  await expect(page.locator("tr:has([data-email])")).toHaveCount(1);
  await expect(launch).toBeVisible();
  await page.getByLabel("Search emails").fill("");

  // Each opens where it's edited.
  await emailRow(page, "Weekly report").click();
  await expect(page).toHaveURL(/\/admin\/automations\?recipe=weekly-report$/);
  await page.goBack();
  await emailRow(page, "Notes from renewal season").click();
  await expect(page).toHaveURL(/\/admin\/newsletter\/post_renewal$/);
  await page.goBack();
  // A campaign, an automation's email and a template open in the email
  // builder (PRD 146, part A).
  await emailRow(page, "Launch week").click();
  await expect(page).toHaveURL(/\/admin\/email\/campaigns\/camp_launch$/);
  await page.goBack();
  await emailRow(page, "Welcome series").click();
  await expect(page).toHaveURL(
    /\/admin\/automations\/people\/flow_welcome\/emails\/step_hello$/,
  );
  await page.goBack();
  await emailRow(page, monthly.name).click();
  await expect(page).toHaveURL(/\/admin\/email\/library\/tpl_monthly$/);
});

test("Campaigns and Templates are views of the list, in its address; the grid draws each email", async ({
  page,
}) => {
  await signedIn(page, "admin");
  await page.goto("/admin/email");
  const streams = page.getByRole("navigation", { name: "Streams" });

  await streams.getByRole("link", { name: /^Campaigns/ }).click();
  await expect(page).toHaveURL(/\/admin\/email\?view=campaigns$/);
  await expect(
    streams.getByRole("link", { name: /^Campaigns/ }),
  ).toHaveAttribute("aria-current", "page");
  await expect(
    page.getByText(
      "One email to a segment of people, sent when you press Send or at the time you set.",
    ),
  ).toBeVisible();
  await expect(page.locator("tr:has([data-email])")).toHaveCount(1);
  await expect(emailRow(page, "Launch week")).toBeVisible();
  // In Campaigns, New makes a campaign.
  await page.getByRole("button", { name: "New campaign" }).click();
  await expect(
    page.getByRole("dialog", { name: "New campaign" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");

  await streams.getByRole("link", { name: /^Templates/ }).click();
  await expect(page).toHaveURL(/\/admin\/email\?view=templates$/);
  await expect(page.locator("tr:has([data-email])")).toHaveCount(2);
  await expect(emailRow(page, "Announcement")).toContainText("Built in");
  await expect(emailRow(page, monthly.name)).toContainText("Edited");

  // The grid keeps the view, and draws each email once it's near.
  await page.getByRole("radio", { name: "Grid" }).click();
  await expect(page).toHaveURL(/view=templates&layout=grid$/);
  const card = page.getByRole("listitem", { name: monthly.name });
  await expect(
    card.frameLocator("iframe").getByText(`Drawn: saved:${monthly.id}`),
  ).toBeVisible();
  await expect(
    page.getByRole("listitem", { name: "Sign-in link" }),
  ).toHaveCount(0);
  // Reloaded, it's the same view.
  await page.reload();
  await expect(
    page.getByRole("listitem", { name: "Announcement" }),
  ).toBeVisible();

  // The old pages' addresses lead to their views.
  await page.goto("/admin/email/campaigns");
  await expect(page).toHaveURL(/\/admin\/email\?view=campaigns$/);
  await page.goto("/admin/email/library");
  await expect(page).toHaveURL(/\/admin\/email\?view=templates$/);
  await page.goto("/admin/email?view=templates&layout=grid");

  // All, as a grid, draws every stream's emails.
  await streams.getByRole("link", { name: /^All/ }).click();
  await expect(page).toHaveURL(/\/admin\/email\?layout=grid$/);
  const signIn = page.getByRole("listitem", { name: "Sign-in link" });
  await expect(
    signIn.frameLocator("iframe").getByText("Drawn: account.magicLink"),
  ).toBeVisible();
  // The whole card opens the email; there's no "Edit the words".
  await expect(page.getByText("Edit the words")).toHaveCount(0);
  // Last, as the editor it opens is still loading when the test ends.
  await signIn.click();
  await expect(page).toHaveURL(/\/admin\/email\/templates\/magicLink$/);
});

test("a group that's all off says so once, quietly, under its heading", async ({
  page,
}) => {
  await signedIn(page, "admin");
  const unset = "Email isn't set up: add RESEND_API_KEY and EMAIL_FROM";
  const account = (emailKind: "magicLink" | "resetPassword", name: string) =>
    row({
      id: `account.${emailKind}`,
      stream: "account",
      ref: { kind: "account", emailKind },
      name,
      to: "One person",
      state: "off",
      note: unset,
      logged: false,
    });
  const welcome = (welcomeId: "welcome-1" | "welcome-2", name: string) =>
    row({
      id: `welcome:${welcomeId}`,
      stream: "newsletter",
      ref: { kind: "welcome", welcomeId },
      name,
      to: "New subscribers",
      state: "off",
      note: emailListBlockedNote,
    });
  await page.route("**/api/admin/email/list", (route) =>
    route.fulfill({
      json: {
        emails: [
          account("magicLink", "Sign-in link"),
          account("resetPassword", "Password reset"),
          welcome("welcome-1", "Welcome email 1"),
          welcome("welcome-2", "Welcome email 2"),
        ],
        morePosts: 0,
      } satisfies EmailList,
    }),
  );
  await page.goto("/admin/email");
  await expect(emailRow(page, "Password reset")).toBeVisible();

  // Said once, under the group's heading, not on each row; the newsletter's
  // test-list hold is the sending alert's to say.
  const notice = page.locator("[data-email-off]");
  await expect(notice).toHaveCount(1);
  await expect(notice).toHaveText(
    "Each one is off: email isn't set up: add RESEND_API_KEY and EMAIL_FROM.",
  );
  await expect(
    page.locator("[data-stream=account] [data-email-off]"),
  ).toHaveCount(1);
  await expect(emailRow(page, "Password reset")).not.toContainText(
    "isn't set up",
  );
  // The reason, once on the page (getByText ignores case).
  await expect(page.getByText(unset)).toHaveCount(1);
});

test("an admin designs every email in the editor's Styles: contrast is checked, the canvas follows, Save saves", async ({
  page,
  isMobile,
}) => {
  await signedIn(page, "admin");
  const saves: EmailDesignSave[] = [];
  let current = state;
  await page.route("**/api/admin/email/design", (route) => {
    if (route.request().method() !== "PUT")
      return route.fulfill({ json: current });
    const sent = route.request().postDataJSON() as EmailDesignSave;
    saves.push(sent);
    current = {
      ...state,
      design: {
        ...sent,
        footer: {
          ...sent.footer,
          postalAddress:
            sent.footer.postalAddress ?? state.design.footer.postalAddress,
        },
      },
      saved: true,
      updatedAt: now,
      updatedBy: "Grace",
    };
    return route.fulfill({ json: current });
  });
  await stubAccountEmail(page);
  // The old styles page had a sample: there's none now, so it goes to the
  // list (PRD 146, part C).
  await page.goto("/admin/email/design");
  await expect(page).toHaveURL(/\/admin\/email$/);
  await expect(page.locator("tr:has([data-email])").first()).toBeVisible();
  // Admin search's "Email styles" opens the password reset on Styles.
  await page.goto("/admin/email/templates/resetPassword?tab=styles");

  // The email itself, open on Styles.
  const canvas = page.locator("[data-email-root]");
  await expect(
    canvas.getByRole("heading", { name: "Reset your password" }),
  ).toBeVisible();
  await expect(page.getByRole("tab", { name: "Styles" })).toHaveAttribute(
    "data-state",
    "active",
  );
  const save = page.getByRole("button", { name: "Save styles" });
  await expect(save).toBeDisabled();

  // Text too close to the card is refused, with the reason.
  await page.getByRole("button", { name: /^Text/ }).click();
  const text = page.getByLabel("Text", { exact: true });
  await text.fill("#dddddd");
  await text.press("Enter");
  await expect(page.getByText(/Text on the card is .*4\.5:1/)).toBeVisible();
  await expect(save).toBeDisabled();
  await text.fill("#1f1a14");
  await text.press("Enter");
  await expect(page.getByText(/Text on the card is/)).toHaveCount(0);

  // A new accent redraws the canvas as it's typed.
  await page.getByRole("button", { name: /^Accent/ }).click();
  const accent = page.getByLabel("Accent", { exact: true });
  await accent.fill("#0b6e4f");
  await accent.press("Enter");
  await expect(
    canvas.locator('[style*="rgb(11, 110, 79)"]').first(),
  ).toBeAttached();

  // The button's shape and a social link, then Save.
  await page.getByRole("radio", { name: "Pill" }).click();
  await page.getByRole("button", { name: "Add a link" }).click();
  await page.getByLabel("Link 1: address").fill("https://github.com/acme");
  await save.click();
  await expect(
    page.getByText("Saved: every email from now on is drawn in it"),
  ).toBeVisible();
  expect(saves).toHaveLength(1);
  expect(saves[0]?.colors).toEqual({
    ...defaultEmailDesign.colors,
    accent: "#0b6e4f",
    text: "#1f1a14",
  });
  expect(saves[0]?.button).toBe("pill");
  expect(saves[0]?.footer.socials).toEqual([
    { network: "x", url: "https://github.com/acme" },
  ]);
  // The address wasn't changed here, so it isn't sent: the newsletter's stays.
  expect(saves[0]?.footer).not.toHaveProperty("postalAddress");
  await expect(save).toBeDisabled();

  // Dark redraws the sample as a mail app's dark mode would.
  if (isMobile) await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Dark", exact: true }).click();
  await expect(canvas).toHaveAttribute("data-email-view", "dark");

  // A change not saved asks before leaving.
  if (isMobile) await page.getByRole("button", { name: "Insert" }).click();
  await page.getByRole("tab", { name: "Styles" }).click();
  await page.getByRole("radio", { name: "Square" }).click();
  if (isMobile) await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Back to emails" }).click();
  const leave = page.getByRole("alertdialog", {
    name: "Leave without saving your styles?",
  });
  await expect(leave).toBeVisible();
  await leave.getByRole("button", { name: "Stay" }).click();
  await expect(page).toHaveURL(/\/admin\/email\/templates\/resetPassword/);
  expect(saves).toHaveLength(1);
});

test("the demo login reads every email and the design but changes nothing", async ({
  page,
}) => {
  await signedIn(page, "viewer");
  await page.goto("/admin/email");
  await expect(emailRow(page, "Sign-in link")).toBeVisible();
  await expect(emailRow(page, monthly.name)).toBeVisible();
  await expect(page.getByRole("button", { name: /^More for/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "New email" })).toHaveCount(0);
  await page.goto("/admin/email?view=templates");
  await expect(emailRow(page, monthly.name)).toBeVisible();
  await expect(page.getByRole("button", { name: "New template" })).toHaveCount(
    0,
  );

  await stubAccountEmail(page);
  await page.goto("/admin/email/templates/resetPassword?tab=styles");
  await expect(
    page
      .locator("[data-email-root]")
      .getByRole("heading", { name: "Reset your password" }),
  ).toBeVisible();
  // The styles read, and nothing opens to change them.
  const accent = page.getByRole("button", { name: /^Accent/ });
  await expect(accent).toContainText(defaultEmailDesign.colors.accent);
  await expect(accent).toBeDisabled();
  await expect(page.getByRole("button", { name: "Save styles" })).toHaveCount(
    0,
  );
});

/* Templates ------------------------------------------------------------- */

const library: EmailTemplateLibrary = {
  starters: emailStarters({
    siteName: "Acme",
    posts: [{ slug: "renewal-notes", title: "Notes from renewal season" }],
    products: [{ slug: "field-notebook", title: "Field notebook" }],
  }),
  saved: [monthly],
};

/** The saved templates, the list that shows them, and what's written. */
async function withLibrary(page: BrowserPage) {
  const writes: { method: string; body: unknown }[] = [];
  let current = library;
  await page.route("**/api/admin/email/library", (route) =>
    route.fulfill({ json: current }),
  );
  await page.route("**/api/admin/email/list", (route) =>
    route.fulfill({ json: listOf(current.saved) }),
  );
  await page.route(`**/api/admin/email/library/${monthly.id}`, (route) => {
    const method = route.request().method();
    if (method === "DELETE") {
      writes.push({ method, body: null });
      current = { ...current, saved: [] };
      return route.fulfill({ status: 204, body: "" });
    }
    const body = route.request().postDataJSON() as Partial<EmailSavedTemplate>;
    writes.push({ method, body });
    const saved = {
      ...monthly,
      ...body,
      updatedAt: "2026-12-08T10:05:00.000Z",
    };
    current = { ...current, saved: [saved] };
    return route.fulfill({ json: saved });
  });
  return writes;
}

test("in Templates, an admin renames and deletes a saved template", async ({
  page,
}) => {
  await signedIn(page, "admin");
  const writes = await withLibrary(page);
  await page.goto("/admin/email?view=templates");

  // Renamed: only its name changes.
  await page.getByRole("button", { name: `More for ${monthly.name}` }).click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  const rename = page.getByRole("dialog", { name: "Rename the template" });
  await rename.getByLabel("Template name").fill("Monthly news");
  await rename.getByRole("button", { name: "Rename" }).click();
  await expect(rename).toBeHidden();
  await expect(emailRow(page, "Monthly news")).toBeVisible();
  expect(writes[0]).toEqual({
    method: "PUT",
    body: {
      name: "Monthly news",
      subject: monthly.subject,
      preheader: monthly.preheader,
      body: monthly.body,
    },
  });

  // Deleted, after asking.
  await page.getByRole("button", { name: "More for Monthly news" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  const confirm = page.getByRole("alertdialog", {
    name: /Delete .Monthly news.\?/,
  });
  await confirm.getByRole("button", { name: "Delete" }).click();
  await expect(emailRow(page, "Monthly news")).toHaveCount(0);
  await expect(page.locator("tr:has([data-email])")).toHaveCount(1);
  expect(writes.map((write) => write.method)).toEqual(["PUT", "DELETE"]);
});
