import { expect, type Page, test } from "@playwright/test";
import {
  type AccountEmailDesign,
  type EmailList,
  type EmailVersion,
  type EmailVersionList,
  emailTreeFromTemplateHtml,
  type PagePreviewLinkCreated,
  type PagePreviewLinkList,
} from "@repo/contracts";
import { signedIn } from "./email-editor-stubs";

// An account email in the editor (PRD 146, part C), against a stubbed API.
// The reset-password email opens on the canvas, made from its template:
// its action button stays (it can't be deleted, and its link isn't
// offered), changes are a draft until Publish, History shows a version
// and Share makes a link. The demo login looks and changes nothing. What
// sends after Publish, Reset and the test send are tested against a
// database in apps/server (email-account-design.test.ts).
const now = "2026-12-09T10:00:00.000Z";
const canvas = (page: Page) => page.locator("[data-email-root]");

const start: AccountEmailDesign = {
  kind: "resetPassword",
  label: "Reset password",
  description: "The link to choose a new password.",
  variables: [
    { name: "name", label: "Their name", required: false },
    { name: "url", label: "The link", required: true },
    { name: "siteName", label: "Site name", required: false },
  ],
  draft: {
    design: emailTreeFromTemplateHtml(
      '<h1>Reset your password</h1><p>Hi {{name}}, use the button to choose a new one.</p><a href="{{url}}">Choose a new password</a>',
    ),
    subject: "Reset your {{siteName}} password",
    preheader: "Use the link inside to choose a new password.",
    updatedAt: now,
  },
  live: "code",
  changed: false,
  footer: {
    reason: "You're getting this because someone asked to reset your password.",
    links: [],
  },
  sample: {
    values: {
      name: "Sam",
      url: "https://acme.example/reset?token=sample",
      siteName: "Acme",
    },
    message: {},
  },
  publishedAt: null,
  publishedBy: null,
};

const version: EmailVersion = {
  id: "ver_1",
  number: 1,
  event: "saved",
  changes: {
    added: 0,
    changed: 0,
    removed: 0,
    moved: 0,
    fields: [],
    first: true,
  },
  summary: "First saved copy",
  author: { id: "user_e2e", name: "Grace" },
  createdAt: now,
  updatedAt: now,
  snapshot: {
    design: start.draft.design,
    subject: start.draft.subject,
    preheader: start.draft.preheader,
  },
  html: "<p>Version one, as it arrived</p>",
};

/** The account email's API: what's saved and published. */
async function stubAccountEmail(page: Page) {
  const saves: Record<string, unknown>[] = [];
  const published: string[] = [];
  const links: string[] = [];
  let current = start;
  const api = "**/api/admin/email/templates/resetPassword/design";
  await page.route(api, (route) => {
    if (route.request().method() !== "PUT")
      return route.fulfill({ json: current });
    const body = route.request().postDataJSON() as Record<string, unknown>;
    saves.push(body);
    const updatedAt = new Date().toISOString();
    const { baseUpdatedAt: _base, ...fields } = body;
    current = {
      ...current,
      changed: true,
      draft: { ...current.draft, ...fields, updatedAt },
    };
    return route.fulfill({ json: { updatedAt } });
  });
  await page.route(`${api}/preview`, (route) =>
    route.fulfill({
      json: {
        subject: "Reset your Acme password",
        html: "<p>Drawn</p>",
        bytes: 4000,
      },
    }),
  );
  await page.route(`${api}/publish`, (route) => {
    published.push("resetPassword");
    current = {
      ...current,
      live: "design",
      changed: false,
      publishedAt: now,
      publishedBy: "Grace",
    };
    return route.fulfill({ json: current });
  });
  // Admin → Emails lists it among every email (PRD 146, part B1).
  await page.route("**/api/admin/email/list", (route) =>
    route.fulfill({
      json: {
        emails: [
          {
            id: "account.resetPassword",
            stream: "account",
            ref: { kind: "account", emailKind: "resetPassword" },
            name: "Reset password",
            subject: "Reset your Acme password",
            context: "Forgot password, on the sign-in page",
            to: "The member who asked",
            state: "on",
            note: null,
            scheduledAt: null,
            lastSentAt: null,
            logged: false,
            updatedAt: null,
            edited: false,
            results: null,
          },
        ],
        morePosts: 0,
      } satisfies EmailList,
    }),
  );
  const emailApi = "**/api/admin/emails/account%3AresetPassword";
  await page.route(`${emailApi}/comments`, (route) =>
    route.fulfill({ json: { threads: [] } }),
  );
  await page.route(`${emailApi}/versions`, (route) =>
    route.fulfill({
      json: { versions: [version], keep: 50 } satisfies EmailVersionList,
    }),
  );
  await page.route(`${emailApi}/versions/ver_1`, (route) =>
    route.fulfill({ json: version }),
  );
  await page.route(`${emailApi}/preview-links`, (route) => {
    if (route.request().method() !== "POST")
      return route.fulfill({
        json: { links: [], limit: 10 } satisfies PagePreviewLinkList,
      });
    links.push("made");
    return route.fulfill({
      json: {
        link: {
          id: "link_1",
          createdAt: now,
          expiresAt: "2026-12-16T10:00:00.000Z",
          createdBy: { id: "user_e2e", name: "Grace" },
        },
        token: "tok_email",
        path: "/preview/email/tok_email",
      } satisfies PagePreviewLinkCreated,
    });
  });
  return { saves, published, links };
}

test("an admin designs an account email on the canvas, keeps its action button and publishes it", async ({
  page,
  isMobile,
}) => {
  await signedIn(page, "admin");
  const { saves, published } = await stubAccountEmail(page);
  // The list's old address leads to Admin → Emails, whose row opens it.
  await page.goto("/admin/email/templates");
  await expect(page).toHaveURL(/\/admin\/email$/);
  await page
    .locator("tr[data-email], [data-email]")
    .filter({ hasText: "Reset password" })
    .first()
    .click();
  await expect(page).toHaveURL(/\/admin\/email\/templates\/resetPassword$/);

  // Its template, as blocks on the canvas, with its footer.
  await expect(
    canvas(page).getByRole("heading", { name: "Reset your password" }),
  ).toBeVisible();
  await expect(canvas(page)).toContainText("Choose a new password");
  await expect(canvas(page)).toContainText(
    "You're getting this because someone asked to reset your password.",
  );

  // Nothing to publish yet: it sends the template it came with.
  const publish = page.getByRole("button", { name: "Publish", exact: true });
  await expect(publish).toBeDisabled();

  // The action button: its link isn't offered, and it can't be deleted
  // (a phone edits it the same way, from its sheet).
  if (!isMobile) {
    const button = canvas(page).getByText("Choose a new password");
    await button.click();
    const style = page.getByRole("complementary", { name: "Style" });
    await expect(
      style.getByRole("heading", { name: "Action button" }),
    ).toBeVisible();
    await expect(style.getByRole("textbox", { name: "Address" })).toHaveCount(
      0,
    );
    await expect(style).toContainText("its link is filled in for each reader");
    await button.click();
    await page.keyboard.press("Delete");
    await expect(
      page.getByText(/The action button stays: it carries the email's link/),
    ).toBeVisible();
    await expect(button).toBeVisible();
  }

  // A change is a draft, saved against the draft it was made on.
  await page.getByRole("button", { name: "Insert", exact: true }).click();
  await page.getByRole("button", { name: "Divider", exact: true }).click();
  await expect.poll(() => saves.length).toBeGreaterThan(0);
  expect(saves[0]?.baseUpdatedAt).toBe(now);
  await expect(publish).toBeEnabled();

  // Publish sends the design from the next email on.
  await publish.click();
  await expect(
    page.getByText(
      "Published. The next “Reset password” email sends like this.",
    ),
  ).toBeVisible();
  expect(published).toEqual(["resetPassword"]);
  await expect(publish).toBeDisabled();
});

test("an account email's history shows a version, and Share makes a link", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "History and Share sit in the desktop top bar");
  await signedIn(page, "admin");
  const { links } = await stubAccountEmail(page);
  await page.goto("/admin/email/templates/resetPassword");
  await expect(
    canvas(page).getByRole("heading", { name: "Reset your password" }),
  ).toBeVisible();

  // History: the version, drawn as it arrived.
  await page.getByRole("button", { name: "History", exact: true }).click();
  const history = page.getByRole("dialog", { name: "History" });
  await expect(history.getByText("First saved copy")).toBeVisible();
  await expect(
    history
      .frameLocator("iframe")
      .first()
      .getByText("Version one, as it arrived"),
  ).toBeVisible();
  await expect(history.getByRole("button", { name: /Restore/ })).toBeVisible();
  await page.keyboard.press("Escape");

  // Share: a link to the email as it would arrive.
  await page.getByRole("button", { name: "Share", exact: true }).click();
  const share = page.getByRole("dialog", { name: "Share a preview" });
  await expect(share).toContainText("sees this email as it would arrive");
  await share.getByRole("button", { name: "Create link" }).click();
  await expect(
    share.getByRole("textbox", { name: "Preview link" }),
  ).toHaveValue(/\/preview\/email\/tok_email$/);
  expect(links).toEqual(["made"]);
});

test("a shared email opens for anyone with the link", async ({ page }) => {
  await page.route("**/api/preview/email/tok_email", (route) =>
    route.fulfill({
      json: {
        name: "Reset password",
        subject: "Reset your Acme password",
        preheader: "Use the link inside to choose a new password.",
        html: "<p>The email, as it would arrive</p>",
        expiresAt: "2026-12-16T10:00:00.000Z",
      },
    }),
  );
  await page.goto("/preview/email/tok_email");
  await expect(
    page.getByRole("heading", { name: "Reset your Acme password" }),
  ).toBeVisible();
  await expect(
    page.frameLocator("iframe").getByText("The email, as it would arrive"),
  ).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    /noindex/,
  );
});

test("the demo login opens an account email but changes nothing", async ({
  page,
}) => {
  const { saves } = await signedIn(page, "viewer").then(async (shell) => ({
    ...shell,
    ...(await stubAccountEmail(page)),
  }));
  await page.goto("/admin/email/templates/resetPassword");
  await expect(
    canvas(page).getByRole("heading", { name: "Reset your password" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Publish", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Send me a test" }),
  ).toHaveCount(0);
  expect(saves).toHaveLength(0);
});
