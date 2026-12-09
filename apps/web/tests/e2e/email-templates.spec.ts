import { type Page as BrowserPage, expect, test } from "@playwright/test";
import type {
  EmailCatalog,
  EmailList,
  EmailTemplateDetail,
  EmailTemplateDraft,
  EmailTemplateSummary,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Admin → Emails (PRD 116, part B), against a stubbed API. An admin opens
// an email from the list, edits its subject and words with the variables
// it's given, sees the server's preview of the draft (and a warning near
// Gmail's clip), can't save a draft without the link the email needs, then
// saves and finds the version in its history. The demo login reads only.
// What sends after a save, the test send and Reset are tested against a
// database in apps/server.
const now = "2026-12-04T10:00:00.000Z";

const summary = (
  edited: boolean,
  version: number | null,
): EmailTemplateSummary => ({
  kind: "resetPassword",
  label: "Reset password",
  description: "The link to choose a new password.",
  edited,
  version,
  updatedAt: edited ? now : null,
  updatedBy: edited ? "Grace" : null,
});

const start: EmailTemplateDetail = {
  ...summary(false, null),
  variables: [
    { name: "name", label: "Their name", required: false },
    { name: "url", label: "The link", required: true },
    { name: "siteName", label: "Site name", required: false },
  ],
  default: {
    subject: "Reset your {{siteName}} password",
    preview: "Use the link inside to choose a new password.",
    html: '<h1>Reset your password</h1><p>Hi {{name}},</p><a data-id="react-email-button" href="{{url}}">Choose a new password</a>',
  },
  sample: {
    subject: "Reset your Acme password",
    html: "<p>What sends now</p>",
    bytes: 6000,
  },
  current: null,
  versions: [],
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
  await page.route("**/api/admin/email/templates", (route) =>
    route.fulfill({ json: { templates: [summary(false, null)] } }),
  );
  // Admin → Emails lists it among every email (PRD 146).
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
  await page.route("**/api/admin/email/catalog", (route) =>
    route.fulfill({
      json: {
        emails: [
          {
            id: "account.resetPassword",
            stream: "account",
            label: "Reset password",
            description: "The link to choose a new password.",
            to: "The member who asked",
            sentBy: "Forgot password, on the sign-in page",
            on: true,
            status: "On",
            edited: false,
            open: {
              to: "/admin/email/templates/resetPassword",
              label: "Open the email",
            },
          },
        ],
      } satisfies EmailCatalog,
    }),
  );
  await page.route("**/api/admin/email/catalog/*/preview", (route) =>
    route.fulfill({
      json: {
        subject: "Reset your Acme password",
        html: "<p>Hi</p>",
        bytes: 2,
      },
    }),
  );
}

test("an admin edits an email's words, previews the draft and saves it", async ({
  page,
}) => {
  await signedIn(page, "admin");
  const previews: EmailTemplateDraft[] = [];
  const saves: EmailTemplateDraft[] = [];
  await page.route("**/api/admin/email/templates/resetPassword", (route) => {
    if (route.request().method() !== "PUT")
      return route.fulfill({ json: start });
    const draft = route.request().postDataJSON() as EmailTemplateDraft;
    saves.push(draft);
    return route.fulfill({
      json: {
        ...start,
        ...summary(true, 1),
        current: draft,
        versions: [
          {
            version: 1,
            reset: false,
            subject: draft.subject,
            preview: draft.preview,
            createdAt: now,
            author: "Grace",
          },
        ],
      } satisfies EmailTemplateDetail,
    });
  });
  await page.route(
    "**/api/admin/email/templates/resetPassword/preview",
    (route) => {
      const draft = route.request().postDataJSON() as EmailTemplateDraft;
      previews.push(draft);
      return route.fulfill({
        json: {
          subject: draft.subject.replace("{{siteName}}", "Acme"),
          html: "<p>Your draft, rendered</p>",
          bytes: 95 * 1024,
        },
      });
    },
  );

  // The list's old address leads to Admin → Emails.
  await page.goto("/admin/email/templates");
  await expect(page).toHaveURL(/\/admin\/email$/);
  await page
    .locator("tr[data-email]")
    .filter({ hasText: "Reset password" })
    .click();
  await expect(page).toHaveURL(/\/admin\/email\/templates\/resetPassword$/);

  // It starts from the template in code, showing what sends now.
  const words = page.getByRole("textbox", { name: "Words" });
  await expect(words).toContainText("Reset your password");
  await expect(words.getByText("Choose a new password")).toBeVisible();
  const preview = page.frameLocator("iframe[title^='Reset password']");
  await expect(preview.getByText("What sends now")).toBeVisible();
  await expect(page.getByRole("button", { name: "Discard" })).toHaveCount(0);

  // A variable chip goes where the cursor was in the subject.
  const subject = page.getByRole("textbox", { name: "Subject" });
  await subject.fill("Reset your {{siteName}} password now, ");
  await subject.evaluate((input: HTMLInputElement) =>
    input.setSelectionRange(input.value.length, input.value.length),
  );
  await page.getByRole("button", { name: /^Add their name/ }).click();
  await expect(subject).toHaveValue(
    "Reset your {{siteName}} password now, {{name}}",
  );
  await expect(page.getByRole("button", { name: "Discard" })).toBeVisible();

  // The preview is the server's render of the draft, sized against the clip.
  await expect(preview.getByText("Your draft, rendered")).toBeVisible();
  await expect(
    page.getByText("Reset your Acme password now, {{name}}"),
  ).toBeVisible();
  await expect(page.getByText(/close to where Gmail clips it/)).toBeVisible();
  expect(previews.at(-1)?.content.type).toBe("doc");

  // Without the link the email needs, it isn't saved.
  await words.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Just words");
  await expect(
    page.getByText("Add {{url}}: this email is no use without it.").first(),
  ).toBeVisible();
  await page.getByRole("button", { name: "Save" }).click();
  expect(saves).toHaveLength(0);

  // Back to the saved words, then a change that keeps the link saves.
  await page.getByRole("button", { name: "Discard" }).click();
  await expect(words.getByText("Choose a new password")).toBeVisible();
  await subject.fill("Choose a new {{siteName}} password");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Your edit")).toBeVisible();
  expect(saves).toHaveLength(1);
  expect(saves[0]?.subject).toBe("Choose a new {{siteName}} password");
  expect(JSON.stringify(saves[0]?.content)).toContain("{{url}}");
  await expect(page.getByRole("button", { name: "Discard" })).toHaveCount(0);

  await page.getByRole("tab", { name: /History/ }).click();
  await expect(page.getByText("Version 1")).toBeVisible();
  await expect(page.getByText("Sends now")).toBeVisible();

  // A version's words load when asked for; the latest is no change.
  await page.route(
    "**/api/admin/email/templates/resetPassword/versions/1",
    (route) => route.fulfill({ json: { version: 1, edit: saves[0] } }),
  );
  await subject.fill("Something else");
  await page
    .getByRole("button", { name: "Load version 1 into the editor" })
    .click();
  await expect(subject).toHaveValue("Choose a new {{siteName}} password");
  await expect(page.getByRole("button", { name: "Discard" })).toHaveCount(0);
});

test("the demo login reads an email but can't change it", async ({ page }) => {
  await signedIn(page, "viewer");
  await page.route("**/api/admin/email/templates/resetPassword", (route) =>
    route.fulfill({ json: start }),
  );
  await page.goto("/admin/email/templates/resetPassword");

  await expect(page.getByRole("textbox", { name: "Words" })).toContainText(
    "Reset your password",
  );
  await expect(page.getByRole("textbox", { name: "Subject" })).toBeDisabled();
  await expect(page.getByRole("textbox", { name: "Words" })).toHaveAttribute(
    "contenteditable",
    "false",
  );
  await expect(page.getByRole("button", { name: "Save" })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Send me a test" }),
  ).toHaveCount(0);
});
