import { expect, type Page, test } from "@playwright/test";
import { campaign, signedIn } from "./email-editor-stubs";

// Emails in the page editor (PRD 146), against a stubbed API. An admin
// opens a campaign on the canvas, adds a button from Insert, sees Checks
// hold the send until the button has a link, jumps to it from Checks,
// gives it one and sends; the subject line is typed in the top bar. A
// template and an automation's email open the same way, and the email
// styles open on a sample in Styles. The demo login only looks. What's
// saved and sent is tested against a database in apps/server
// (email-builder.test.ts).
const canvas = (page: Page) => page.locator("[data-email-root]");

test("an admin builds a campaign on the canvas, fixes what Checks finds and sends it", async ({
  page,
  isMobile,
}) => {
  const { saves, published } = await signedIn(page, "admin");
  await page.goto(`/admin/email/campaigns/${campaign.id}`);

  // The email on the canvas, drawn as it's sent: its words and its footer.
  await expect(canvas(page).getByText("Spring is here")).toBeVisible();
  await expect(canvas(page)).toContainText("twenty percent");
  await expect(canvas(page)).toContainText(
    "You're getting this because you subscribed to Acme.",
  );
  await expect(canvas(page)).toContainText("Unsubscribe");

  // The subject line, typed in place (a phone's is under its button).
  if (isMobile)
    await page.getByRole("button", { name: "Subject line" }).click();
  const subject = page.getByRole("textbox", { name: "Subject", exact: true });
  await expect(subject).toHaveValue("Twenty percent off");
  await subject.fill("Spring: twenty percent off");
  await expect
    .poll(() =>
      saves.some((save) => save.subject === "Spring: twenty percent off"),
    )
    .toBe(true);
  if (isMobile) await page.keyboard.press("Escape");

  // A button from Insert, with no link yet.
  await page.getByRole("button", { name: "Insert", exact: true }).click();
  await page.getByRole("button", { name: "Button", exact: true }).click();
  await expect(canvas(page).getByText("Read more")).toBeVisible();
  await expect(canvas(page).getByText("No link")).toBeVisible();

  // Send refuses, names the check and jumps to it: on a phone, straight to
  // the button's panel.
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(
    page.getByText('Fix this first: The button "Read more" has no link.'),
  ).toBeVisible();
  if (!isMobile) {
    const checks = page.getByRole("list", { name: "To fix" });
    await expect(checks).toContainText('The button "Read more" has no link.');
    await checks.getByRole("button", { name: /has no link/ }).click();
  }

  // Its link, set in the Style panel.
  const style = page.getByRole("complementary", { name: "Style" });
  await expect(style.getByRole("heading", { name: "Button" })).toBeVisible();
  const address = style.getByRole("textbox", { name: "Address" });
  await address.fill("https://example.com/spring");
  await address.press("Enter");
  if (isMobile) await page.getByRole("button", { name: "Done" }).click();
  await expect(canvas(page).getByText("No link")).toHaveCount(0);
  await expect
    .poll(() =>
      saves.some((save) =>
        JSON.stringify(save.design ?? "").includes(
          "https://example.com/spring",
        ),
      ),
    )
    .toBe(true);

  // Now it goes.
  await page.getByRole("button", { name: "Send", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Send the campaign" });
  await dialog.getByRole("button", { name: "Send to 12 people" }).click();
  await expect(
    page.getByText("Sent. It's sending to 12 people."),
  ).toBeVisible();
  expect(published).toEqual([campaign.id]);
});

test("Duplicate keeps a row to its columns and the email to one footer", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "A phone has no keyboard shortcuts.");
  const { saves } = await signedIn(page, "admin");
  await page.goto(`/admin/email/campaigns/${campaign.id}`);
  await expect(canvas(page).getByText("Spring is here")).toBeVisible();
  const mod = process.platform === "darwin" ? "Meta" : "Control";

  // Two columns, then the first of them duplicated: the row says no.
  await page.getByRole("button", { name: "Insert", exact: true }).click();
  await page.getByRole("button", { name: "Two columns" }).click();
  await expect
    .poll(() =>
      saves.some((save) =>
        JSON.stringify(save.design ?? "").includes("EmailColumns"),
      ),
    )
    .toBe(true);
  await canvas(page).getByText("Drop blocks here.").first().click();
  await page.keyboard.press(`${mod}+d`);
  await expect(page.getByText(/can't be duplicated where it is/)).toBeVisible();

  // The footer stays one of a kind.
  await canvas(page)
    .getByText("You're getting this because you subscribed to Acme.")
    .click();
  await page.keyboard.press(`${mod}+d`);
  await expect(
    canvas(page).getByText(
      "You're getting this because you subscribed to Acme.",
    ),
  ).toHaveCount(1);
  for (const save of saves) {
    const design = (save.design ?? {}) as Record<
      string,
      { type: { resolvedName: string }; nodes: string[] }
    >;
    for (const node of Object.values(design))
      if (node.type.resolvedName === "EmailColumns")
        expect(node.nodes.length).toBeLessThanOrEqual(2);
    expect(
      Object.values(design).filter(
        (node) => node.type.resolvedName === "EmailFooter",
      ).length,
    ).toBeLessThanOrEqual(1);
  }
});

test("Checks names the subject line, the views redraw the email, and the inbox preview shows it", async ({
  page,
  isMobile,
}) => {
  test.skip(
    isMobile,
    "The views and the inbox preview are the same on a phone",
  );
  await signedIn(page, "admin");
  await page.goto(`/admin/email/campaigns/${campaign.id}`);
  await expect(canvas(page).getByText("Spring is here")).toBeVisible();

  // No preview text: a warning, which jumps to the field.
  await page.getByRole("tab", { name: /Checks/ }).click();
  const warnings = page.getByRole("list", { name: "Worth a look" });
  await warnings.getByRole("button", { name: /no preview text/ }).click();
  await expect(
    page.getByRole("textbox", { name: "Preview text" }),
  ).toBeFocused();

  // Dark, Phone and Images off redraw it.
  await page.getByRole("button", { name: "Dark", exact: true }).click();
  await expect(canvas(page)).toHaveAttribute("data-email-view", "dark");
  await page.getByRole("button", { name: "Phone", exact: true }).click();
  await expect(canvas(page)).toHaveAttribute("data-email-view", "phone");
  await page.getByRole("button", { name: "Images off", exact: true }).click();
  await expect(canvas(page)).toHaveAttribute("data-email-view", "images");

  // As an inbox lists it.
  await page.getByRole("button", { name: "Inbox preview" }).click();
  await expect(page.locator("[data-inbox=gmail]")).toContainText(
    "Twenty percent off",
  );
  await page.getByRole("radio", { name: "Apple Mail" }).click();
  await expect(page.locator("[data-inbox=apple]")).toContainText("Acme");
});

test("a template and an automation's email open in the editor, and the old styles page goes to the list", async ({
  page,
  isMobile,
}) => {
  const { flowSaves } = await signedIn(page, "admin");
  const templateSaves: { url: string; body: string }[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "PUT" &&
      request.url().includes("/api/admin/email/library/tpl_")
    )
      templateSaves.push({
        url: request.url(),
        body: request.postData() ?? "",
      });
  });

  await page.goto("/admin/email/library/tpl_welcome");
  await expect(canvas(page).getByText("Spring is here")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeVisible();
  // A subject line typed just before Back still saves.
  if (!isMobile) {
    await page
      .getByRole("textbox", { name: "Subject", exact: true })
      .fill("Welcome aboard");
    await page.getByRole("button", { name: "Back to templates" }).click();
    await expect
      .poll(() =>
        templateSaves.some((save) => save.body.includes("Welcome aboard")),
      )
      .toBe(true);

    // A template written in words opens converted, but a new subject saves
    // it as it was: its words aren't turned into blocks until the canvas
    // changes.
    await page.goto("/admin/email/library/tpl_words");
    await expect(canvas(page).getByText("A letter in words.")).toBeVisible();
    await page
      .getByRole("textbox", { name: "Subject", exact: true })
      .fill("Still just words");
    await page.getByRole("button", { name: "Back to templates" }).click();
    await expect
      .poll(() =>
        templateSaves.some((save) => save.body.includes("Still just words")),
      )
      .toBe(true);
    const words = templateSaves.filter((save) =>
      save.url.endsWith("tpl_words"),
    );
    expect(words.some((save) => save.body.includes('"design"'))).toBe(false);
  }

  // An automation's email, from Markdown: a first name shows as a sample.
  await page.goto("/admin/automations/people/flow_welcome/emails/step-hello");
  await expect(canvas(page)).toContainText("Thanks for signing up.");
  await expect(canvas(page).locator("[data-email-slot]").first()).toHaveText(
    "Sam",
  );
  await page.getByRole("button", { name: "Insert", exact: true }).click();
  await page.getByRole("button", { name: "Heading", exact: true }).click();
  await expect(canvas(page).getByText("A clear headline")).toBeVisible();
  await expect.poll(() => flowSaves.length).toBeGreaterThan(0);
  expect(JSON.stringify(flowSaves.at(-1))).toContain("A clear headline");

  // There's no sample email to show the styles on: the old page goes to
  // the list, and every email's editor has its Styles tab.
  await page.goto("/admin/email/design");
  await expect(page).toHaveURL(/\/admin\/email$/);
});

test("typing {{ in an email's words suggests its values, with their samples", async ({
  page,
  isMobile,
}) => {
  test.skip(
    isMobile,
    "Typing in place, the Style panel and the top bar need a wide screen",
  );
  const { flowSaves } = await signedIn(page, "admin");
  await page.goto("/admin/automations/people/flow_welcome/emails/step-hello");
  await expect(canvas(page)).toContainText("Thanks for signing up.");
  const suggested = page.getByRole("listbox", { name: "Fields" });

  // On the canvas: "{{fir" lists the first name with its sample, and Enter
  // puts the whole value in, drawn as its chip once typing ends.
  // The canvas's text editor loads in the background: a double-click
  // before it's there only chooses the block.
  const typing = canvas(page).getByRole("textbox", { name: "Text" });
  await expect(async () => {
    await canvas(page).getByText("Thanks for signing up.").dblclick();
    await expect(typing).toBeFocused({ timeout: 1000 });
  }).toPass();
  await typing.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    range.collapse(false);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
  });
  await page.keyboard.type(" See you soon, {{fir");
  const first = suggested.getByRole("option").first();
  await expect(first).toContainText("First name");
  await expect(first).toContainText("Sam");
  await page.keyboard.press("Enter");
  await expect(suggested).toBeHidden();
  await expect(typing).toContainText("See you soon, {{first_name}}");
  await page.keyboard.press("Escape");
  await expect(canvas(page).locator("[data-email-slot]")).toHaveCount(2);
  await expect(canvas(page)).toContainText("See you soon, Sam");
  await expect
    .poll(() => JSON.stringify(flowSaves.at(-1) ?? ""))
    .toContain("See you soon, {{first_name}}");

  // The Style panel's words: Escape closes the list and keeps what's typed.
  await page
    .getByRole("navigation", { name: "Layers" })
    .getByRole("button", { name: /^Text Thanks for signing up/ })
    .click();
  const style = page.getByRole("complementary", { name: "Style" });
  const words = style.getByRole("textbox", { name: "Words" });
  await words.click();
  await words.evaluate((field: HTMLTextAreaElement) =>
    field.setSelectionRange(field.value.length, field.value.length),
  );
  await words.pressSequentially(" {{");
  await expect(suggested.getByRole("option")).toHaveText([/First name/]);
  await words.press("Escape");
  await expect(suggested).toBeHidden();
  await expect(words).toHaveValue(/\{\{$/);

  // The subject line: Tab puts it in too.
  const subject = page.getByRole("textbox", { name: "Subject", exact: true });
  await subject.fill("Welcome aboard, ");
  await subject.pressSequentially("{{na");
  await expect(first).toContainText("First name");
  await subject.press("Tab");
  await expect(subject).toHaveValue("Welcome aboard, {{first_name}}");
  await expect(subject).toBeFocused();
});

test("the demo login opens a campaign but changes nothing", async ({
  page,
  isMobile,
}) => {
  const { saves } = await signedIn(page, "viewer");
  await page.goto(`/admin/email/campaigns/${campaign.id}`);
  await expect(canvas(page).getByText("Spring is here")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Send", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Send me a test" }),
  ).toHaveCount(0);

  // A layer picked in Layers can't be deleted, duplicated or undone away
  // by its keys: the canvas is shut.
  if (!isMobile) {
    await page
      .getByRole("navigation", { name: "Layers" })
      .getByText("Spring is here")
      .click();
    const mod = process.platform === "darwin" ? "Meta" : "Control";
    await page.keyboard.press("Delete");
    await page.keyboard.press(`${mod}+d`);
    await page.keyboard.press(`${mod}+z`);
    await expect(canvas(page).getByText("Spring is here")).toHaveCount(1);
    // The subject line reads, but can't be typed in.
    await expect(
      page.getByRole("textbox", { name: "Subject", exact: true }),
    ).toHaveAttribute("readonly", "");
  }
  expect(saves).toHaveLength(0);
});
