import { expect, type Page, test } from "@playwright/test";
import {
  type AccountEmailDesign,
  emailTreeFromTemplateHtml,
} from "@repo/contracts";
import {
  accountStart,
  accountNow as now,
  stubAccountEmail,
} from "./account-email-stubs";
import { signedIn } from "./email-editor-stubs";

// An account email in the editor (PRD 146, part C), against a stubbed API.
// The reset-password email opens on the canvas, made from its template:
// its action button stays (it can't be deleted, and its link isn't
// offered), changes are a draft until Publish, History shows a version
// and Share makes a link. The demo login looks and changes nothing. What
// sends after Publish, Reset and the test send are tested against a
// database in apps/server (email-account-design.test.ts).
const canvas = (page: Page) => page.locator("[data-email-root]");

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

test("a button's words the email is given show as their sample", async ({
  page,
}) => {
  await signedIn(page, "admin");
  await stubAccountEmail(page);
  // The ticket and after-an-event emails' buttons say `{{title}}`.
  await page.route(
    "**/api/admin/email/templates/resetPassword/design",
    (route) =>
      route.fulfill({
        json: {
          ...accountStart,
          variables: [
            ...accountStart.variables,
            { name: "title", label: "What they asked for", required: false },
          ],
          draft: {
            ...accountStart.draft,
            design: emailTreeFromTemplateHtml(
              '<h1>Thanks for coming</h1><a href="{{url}}">{{title}}</a>',
            ),
          },
          sample: {
            ...accountStart.sample,
            values: {
              ...accountStart.sample.values,
              title: "Watch the replay",
            },
          },
        },
      }),
  );
  await page.goto("/admin/email/templates/resetPassword");
  await expect(
    canvas(page).getByRole("link", { name: "Watch the replay" }),
  ).toBeVisible();
  await expect(canvas(page)).not.toContainText("{{title}}");
});

test("the message block draws the blocks the email is sent with, links not followed", async ({
  page,
  isMobile,
}) => {
  await signedIn(page, "admin");
  await stubAccountEmail(page);
  // The after-an-event email's message: "How was it?" from 1 to 5 and a
  // ticket's QR code, written by the server as blocks. The sample
  // ticket's code comes inline, as the server makes it for the canvas.
  const qr =
    "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==";
  await page.route(
    "**/api/admin/email/templates/resetPassword/design",
    (route) =>
      route.fulfill({
        json: {
          ...accountStart,
          variables: [
            ...accountStart.variables,
            { name: "body", label: "Message", required: true },
          ],
          draft: {
            ...accountStart.draft,
            design: emailTreeFromTemplateHtml(
              '<h1>Thanks for coming</h1><p>{{body}}</p><a href="{{url}}">See the event</a>',
            ),
          },
          sample: {
            ...accountStart.sample,
            message: {
              body: "Thanks for coming to Founders' breakfast.",
              blocks: [
                {
                  type: "paragraph",
                  text: "Thanks for coming to Founders' breakfast.",
                },
                { type: "heading", text: "How was it?" },
                {
                  type: "choices",
                  options: [1, 2, 3, 4, 5].map((score) => ({
                    label: String(score),
                    href: `https://acme.example/feedback/abc.def?score=${score}`,
                  })),
                },
                { type: "image", src: qr, alt: "Ticket K7Q4-M2XD", width: 180 },
              ],
            },
          },
        } satisfies AccountEmailDesign,
      }),
  );
  await page.goto("/admin/email/templates/resetPassword");
  const message = canvas(page).locator("[data-email-message]");
  await expect(message).toContainText("Thanks for coming to Founders'");
  await expect(
    message.getByRole("heading", { name: "How was it?" }),
  ).toBeVisible();
  // The five scores side by side, each a link to its answer.
  const scores = message.getByRole("link");
  await expect(scores).toHaveCount(5);
  await expect(
    message.getByRole("link", { name: "3", exact: true }),
  ).toHaveAttribute("href", "https://acme.example/feedback/abc.def?score=3");
  const [first, last] = await Promise.all([
    message.getByRole("link", { name: "1", exact: true }).boundingBox(),
    message.getByRole("link", { name: "5", exact: true }).boundingBox(),
  ]);
  expect(first && last && Math.abs(first.y - last.y) < 2).toBe(true);
  await expect(
    message.getByRole("img", { name: "Ticket K7Q4-M2XD" }),
  ).toBeVisible();
  // Drawn, not followed.
  await message.getByRole("link", { name: "3", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/email\/templates\/resetPassword$/);

  // With images off, the QR code is its alt text in its place, as an
  // image block's is (the views are the same on a phone).
  if (isMobile) return;
  await page.getByRole("button", { name: "Images off", exact: true }).click();
  await expect(canvas(page)).toHaveAttribute("data-email-view", "images");
  await expect(message.getByRole("img")).toHaveCount(0);
  await expect(message.locator("[data-email-alt]")).toHaveText(
    "Ticket K7Q4-M2XD",
  );
  await expect(message.getByRole("link")).toHaveCount(5);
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
