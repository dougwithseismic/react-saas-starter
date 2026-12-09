import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  defaultEmailDesign,
  type EmailCatalog,
  type EmailDesign,
  type EmailDesignSave,
  type EmailDesignState,
  type EmailSavedTemplate,
  type EmailTemplateLibrary,
  emailStarters,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Admin → Emails and its Design (PRD 145, part A), against a stubbed API.
// The list groups every email by stream, draws each, says why one is off
// and sends a test (or says email isn't set up). Design refuses a colour
// that fails contrast, redraws the preview as it changes, light or dark,
// and saves. Templates (part B) draws the six starting templates and the
// saved ones; an admin renames and deletes a saved one. The demo login reads
// only. What sends after a save is tested against a database in
// apps/server.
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
        label: "Edit the words",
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
}

test("Admin → Emails lists every email by stream, draws each and tests it", async ({
  page,
}) => {
  await signedIn(page, "admin");
  const tests: string[] = [];
  await page.route("**/api/admin/email/catalog/*/test", (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-2) ?? "";
    tests.push(id);
    if (id === "newsletter.post")
      return route.fulfill({
        status: 409,
        json: {
          error: {
            code: "REQUEST_ERROR",
            message:
              "Email isn't set up: choose a sending provider in Newsletter → Sending",
          },
        },
      });
    return route.fulfill({ json: { to: "admin@example.com" } });
  });
  await page.goto("/admin/email");

  for (const stream of ["Account", "Newsletter", "Reports"])
    await expect(
      page.getByRole("heading", { level: 2, name: new RegExp(`^${stream}`) }),
    ).toBeVisible();
  const signIn = page.getByRole("article", { name: "Sign-in link" });
  await expect(signIn.getByText("On", { exact: true })).toBeVisible();
  await expect(signIn.getByText("Your words")).toBeVisible();
  await expect(signIn.getByText("The member signing in")).toBeVisible();
  // Each email is drawn live, once it's near the screen.
  await expect(
    signIn.frameLocator("iframe").getByText("Drawn: Sign-in link"),
  ).toBeVisible();

  // A test goes to you alone.
  await signIn.getByRole("button", { name: "Send me a test" }).click();
  await expect(
    page.getByText("A test went to admin@example.com"),
  ).toBeVisible();

  // One that's off says why, and its test says email isn't set up.
  const post = page.getByRole("article", { name: "Newsletter post" });
  await expect(post.getByText("Off", { exact: true })).toBeVisible();
  await expect(
    post.getByText("choose a sending provider in Newsletter → Sending"),
  ).toBeVisible();
  await post.getByRole("button", { name: "Send me a test" }).click();
  await expect(page.getByText(/^Email isn't set up/)).toBeVisible();
  expect(tests).toEqual(["account.magicLink", "newsletter.post"]);

  // Each opens the page that owns it.
  await page
    .getByRole("article", { name: "Weekly report" })
    .getByRole("link", { name: "Open the recipe" })
    .click();
  await expect(page).toHaveURL(/\/admin\/automations\?recipe=weekly-report$/);
});

test("an admin designs every email: contrast is checked, the preview follows, Save saves", async ({
  page,
}) => {
  await signedIn(page, "admin");
  const previews: { design: EmailDesign; sample?: string }[] = [];
  const saves: EmailDesignSave[] = [];
  await page.route("**/api/admin/email/design/preview", (route) => {
    const body = route.request().postDataJSON() as {
      design: EmailDesign;
      sample?: string;
    };
    previews.push(body);
    return route.fulfill({
      json: {
        subject: "Sign in",
        html: `<html><head></head><body><p>Accent ${body.design.colors.accent} on ${body.sample}</p></body></html>`,
        bytes: 90,
      },
    });
  });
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
  await page.goto("/admin/email");
  await page
    .getByRole("navigation", { name: "Emails" })
    .getByRole("link", { name: "Design" })
    .click();
  await expect(page).toHaveURL(/\/admin\/email\/design$/);

  // It starts from the site's styles, drawn by the server.
  const preview = page.frameLocator(
    "iframe[title='The email in this design, with sample values']",
  );
  await expect(
    preview.getByText(
      `Accent ${defaultEmailDesign.colors.accent} on account.magicLink`,
    ),
  ).toBeVisible();
  const save = page.getByRole("button", { name: "Save", exact: true });
  await expect(save).toBeDisabled();

  // Text too close to the card is refused, with the reason.
  const text = page.getByLabel("Text", { exact: true });
  await text.fill("#dddddd");
  await text.press("Enter");
  await expect(page.getByText(/Text on the card is .*4\.5:1/)).toBeVisible();
  await expect(save).toBeDisabled();
  await text.fill("#1f1a14");
  await text.press("Enter");
  await expect(page.getByText(/Text on the card is/)).toHaveCount(0);

  // A new accent redraws the preview, on whichever email is picked.
  const accent = page.getByLabel("Accent", { exact: true });
  await accent.fill("#0b6e4f");
  await accent.press("Enter");
  await expect(
    preview.getByText("Accent #0b6e4f on account.magicLink"),
  ).toBeVisible();
  await page.getByRole("combobox", { name: "Which email" }).click();
  await page.getByRole("option", { name: "Newsletter post" }).click();
  await expect(
    preview.getByText("Accent #0b6e4f on newsletter.post"),
  ).toBeVisible();
  // Dark mode is the frame's colour scheme, which the email answers to.
  await page.getByRole("radio", { name: "Dark" }).click();
  await expect(
    page.locator(
      "iframe[title='The email in this design, with sample values']",
    ),
  ).toHaveCSS("color-scheme", "dark");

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
  await expect(page.getByText(/Changed .* by Grace/)).toBeVisible();
  await expect(save).toBeDisabled();
});

test("the demo login reads every email and the design but changes nothing", async ({
  page,
}) => {
  await signedIn(page, "viewer");
  await page.route("**/api/admin/email/design/preview", (route) =>
    route.fulfill({
      json: {
        subject: "Sign in",
        html: "<p>Drawn for the demo</p>",
        bytes: 20,
      },
    }),
  );
  await page.goto("/admin/email");
  await expect(
    page.getByRole("article", { name: "Sign-in link" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Send me a test" }),
  ).toHaveCount(0);

  await page.goto("/admin/email/design");
  await expect(
    page
      .frameLocator(
        "iframe[title='The email in this design, with sample values']",
      )
      .getByText("Drawn for the demo"),
  ).toBeVisible();
  await expect(page.getByLabel("Accent", { exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Save" })).toHaveCount(0);
});

/* Templates (part B) ---------------------------------------------------- */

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
const library: EmailTemplateLibrary = {
  starters: emailStarters({
    siteName: "Acme",
    posts: [{ slug: "renewal-notes", title: "Notes from renewal season" }],
    products: [{ slug: "field-notebook", title: "Field notebook" }],
  }),
  saved: [monthly],
};

/** The template list, each template drawn, and what's written to it. */
async function withLibrary(page: BrowserPage) {
  const writes: { method: string; body: unknown }[] = [];
  let current = library;
  await page.route("**/api/admin/email/library", (route) =>
    route.fulfill({ json: current }),
  );
  await page.route("**/api/admin/email/library/*/preview", (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-2);
    return route.fulfill({
      json: { subject: id, html: `<p>Drawn: ${id}</p>`, bytes: 20 },
    });
  });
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

test("Templates draws every template; an admin renames and deletes a saved one", async ({
  page,
}) => {
  await signedIn(page, "admin");
  const writes = await withLibrary(page);
  await page.goto("/admin/email");
  await page
    .getByRole("navigation", { name: "Emails" })
    .getByRole("link", { name: "Templates" })
    .click();
  await expect(page).toHaveURL(/\/admin\/email\/library$/);

  // The six starting templates, each drawn live in the brand once it
  // scrolls near.
  for (const starter of library.starters) {
    const card = page.getByRole("article", { name: starter.name });
    await card.scrollIntoViewIfNeeded();
    await expect(
      card.frameLocator("iframe").getByText(`Drawn: ${starter.key}`),
    ).toBeVisible();
  }
  const saved = page.getByRole("article", { name: monthly.name });
  await expect(
    saved.getByText(/What's new this month · Saved .* by Grace/),
  ).toBeVisible();
  // Drawn once it scrolls near.
  await saved.scrollIntoViewIfNeeded();
  await expect(
    saved.frameLocator("iframe").getByText(`Drawn: ${monthly.id}`),
  ).toBeVisible();

  // Renamed: only its name changes.
  await saved.getByRole("button", { name: "Rename" }).click();
  const rename = page.getByRole("dialog", { name: "Rename the template" });
  await rename.getByLabel("Template name").fill("Monthly news");
  await rename.getByRole("button", { name: "Rename" }).click();
  await expect(rename).toBeHidden();
  await expect(
    page.getByRole("article", { name: "Monthly news" }),
  ).toBeVisible();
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
  await page
    .getByRole("article", { name: "Monthly news" })
    .getByRole("button", { name: "Delete" })
    .click();
  const confirm = page.getByRole("alertdialog", {
    name: /Delete .Monthly news.\?/,
  });
  await confirm.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText(/^None yet\./)).toBeVisible();
  expect(writes.map((write) => write.method)).toEqual(["PUT", "DELETE"]);
});

test("the demo login sees the templates but can't change them", async ({
  page,
}) => {
  await signedIn(page, "viewer");
  const writes = await withLibrary(page);
  await page.goto("/admin/email/library");
  const saved = page.getByRole("article", { name: monthly.name });
  await saved.scrollIntoViewIfNeeded();
  await expect(
    saved.frameLocator("iframe").getByText(`Drawn: ${monthly.id}`),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Rename" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Delete" })).toHaveCount(0);
  expect(writes).toEqual([]);
});
