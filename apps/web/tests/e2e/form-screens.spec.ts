import { expect, type Page, test } from "@playwright/test";
import {
  defaultFormScreen,
  defaultFormSettings,
  type FormDefinition,
  type FormDetail,
  type FormScreens,
  formQuestionCount,
  type PageContent,
  type PublicForm,
} from "@repo/contracts";

// A form's designed Thank you, Error and Closed screens (PRD 87, part A),
// against a stubbed API: an admin designs one in the Build tab, and a
// visitor sees each on a live page. Storage, publishing and the daily cap
// are tested against a database in apps/server
// (tests/integration/form-screens.test.ts).
const now = "2026-11-30T10:00:00.000Z";
const definition: FormDefinition = {
  steps: [
    {
      id: "s1",
      fields: [{ id: "fname", key: "name", type: "text", label: "Name" }],
    },
  ],
  settings: {
    ...defaultFormSettings,
    closedMessage: "Entries closed on Friday.",
  },
};
const form: FormDetail = {
  id: "form_screens",
  name: "Enter the draw",
  slug: "draw",
  status: "live",
  unpublished: false,
  submissions: 0,
  newSubmissions: 0,
  lastSubmissionAt: null,
  updatedAt: now,
  publishedAt: now,
  fields: formQuestionCount(definition),
  draft: definition,
  published: definition,
  screens: {},
  publishedScreens: {},
  layout: null,
  publishedLayout: null,
  pages: [],
};

/** A default screen with its heading reworded. */
function designed(kind: "success" | "closed", heading: string): PageContent {
  const screen = defaultFormScreen(kind, definition.settings);
  for (const node of Object.values(screen))
    if (node.props.tag === "h3") node.props = { ...node.props, text: heading };
  return screen;
}

const node = (
  resolvedName: string,
  props: Record<string, unknown>,
  parent: string | null,
  nodes: string[] = [],
) => ({
  type: { resolvedName },
  isCanvas: parent === null,
  props,
  displayName: resolvedName,
  custom: {},
  hidden: false,
  nodes,
  linkedNodes: {},
  parent,
});

async function session(page: Page, role: "admin" | "viewer" | null) {
  await page.route("**/api/auth/get-session*", (route) =>
    role
      ? route.fulfill({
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
        })
      : route.fulfill({ contentType: "application/json", body: "null" }),
  );
}

/** A page holding the form, which the API answers with `publicForm`. */
async function visit(page: Page, publicForm: Partial<PublicForm>) {
  await session(page, null);
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: {
          page: {
            slug: "draw",
            title: "Draw",
            description: "Draw",
            content: {
              ROOT: node("Page", {}, null, ["form"]),
              form: node("Form", { formId: form.id }, "ROOT"),
            },
            publishedAt: now,
          },
          header: null,
          footer: null,
        },
      }),
  );
  await page.route(`**/api/forms/${form.id}`, (route) =>
    route.fulfill({
      json: {
        id: form.id,
        slug: form.slug,
        status: "live",
        definition,
        screens: {},
        layout: null,
        full: false,
        turnstileSiteKey: null,
        ...publicForm,
      } satisfies PublicForm,
    }),
  );
}

test("a visitor sees the designed Thank you screen, and Send another starts over", async ({
  page,
}) => {
  await visit(page, {
    screens: { success: designed("success", "You're in the draw") },
  });
  const sent: unknown[] = [];
  await page.route(`**/api/forms/${form.id}/submissions`, (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({ json: { ok: true, id: "sub_1" } });
  });

  await page.goto("/draw");
  await page.getByLabel("Name").fill("Ada");
  await page.getByRole("button", { name: "Send" }).click();
  const heading = page.getByRole("heading", { name: "You're in the draw" });
  await expect(heading).toBeVisible();
  // Focus lands on the screen's heading, so a screen reader reads it.
  await expect(heading).toBeFocused();
  await expect(page.getByText("We'll be in touch soon.")).toBeVisible();
  expect(sent).toHaveLength(1);

  await page.getByRole("link", { name: "Send another" }).click();
  await expect(page.getByLabel("Name")).toHaveValue("");
  expect(page.url()).not.toContain("#form-reset");
});

test("a failed send shows the Error screen; Try again sends the same answers", async ({
  page,
}) => {
  await visit(page, {});
  const sent: unknown[] = [];
  await page.route(`**/api/forms/${form.id}/submissions`, (route) => {
    sent.push(route.request().postDataJSON());
    return sent.length < 3
      ? route.fulfill({ status: 500, json: { error: "Down" } })
      : route.fulfill({ json: { ok: true, id: "sub_1" } });
  });

  await page.goto("/draw");
  await page.getByLabel("Name").fill("Ada");
  await page.getByRole("button", { name: "Send" }).click();
  const failed = page.getByRole("heading", {
    name: "Your answers weren't sent",
  });
  await expect(failed).toBeVisible();
  await expect(failed).toBeFocused();
  await expect(page.getByRole("alert")).toContainText(
    "Everything you entered is still here.",
  );

  // Back to the answers: nothing was lost.
  await page.getByRole("link", { name: "Back to your answers" }).click();
  await expect(page.getByLabel("Name")).toHaveValue("Ada");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(failed).toBeVisible();

  // Try again sends them again, and this time they arrive.
  await page.getByRole("link", { name: "Try again" }).click();
  await expect(
    page.getByRole("heading", { name: "Thanks, we've got it" }),
  ).toBeVisible();
  expect(sent).toHaveLength(3);
  for (const body of sent)
    expect((body as { answers: unknown }).answers).toEqual({ name: "Ada" });
});

test("Try again with Turnstile waits for a fresh check, shown on the Error screen", async ({
  page,
}) => {
  // Turnstile, stubbed: the form's check passes by itself, one on the Error
  // screen wants a click. Each token is new; a removed widget is gone.
  await page.addInitScript(() => {
    let drawn = 0;
    const widgets = new Map<string, HTMLElement>();
    (window as unknown as { turnstile: unknown }).turnstile = {
      render(
        element: HTMLElement,
        options: { callback: (token: string) => void },
      ) {
        drawn += 1;
        const id = `widget-${drawn}`;
        const token = `token-${drawn}`;
        widgets.set(id, element);
        const pass = () => {
          if (widgets.has(id)) options.callback(token);
        };
        if (!element.closest("[data-screen]")) setTimeout(pass, 0);
        else {
          const check = document.createElement("button");
          check.type = "button";
          check.textContent = "Verify you are human";
          check.onclick = pass;
          element.append(check);
        }
        return id;
      },
      remove(id: string) {
        widgets.get(id)?.replaceChildren();
        widgets.delete(id);
      },
    };
  });
  await visit(page, { turnstileSiteKey: "site-key" });
  const sent: { turnstileToken?: string; attempt?: string }[] = [];
  await page.route(`**/api/forms/${form.id}/submissions`, (route) => {
    sent.push(route.request().postDataJSON());
    return sent.length === 1
      ? route.fulfill({ status: 500, json: { error: { message: "Down" } } })
      : route.fulfill({ json: { ok: true, id: "sub_1" } });
  });

  await page.goto("/draw");
  await page.getByLabel("Name").fill("Ada");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(
    page.getByRole("heading", { name: "Your answers weren't sent" }),
  ).toBeVisible();
  // The server's fault, said as such.
  await expect(
    page.getByText("Something went wrong on our side. Try again in a moment."),
  ).toBeVisible();

  // The first token is spent: Try again waits for the new check, here.
  await page.getByRole("link", { name: "Try again" }).click();
  await expect(
    page.getByText("Sending again once the check below is done."),
  ).toBeVisible();
  expect(sent).toHaveLength(1);
  await page.getByRole("button", { name: "Verify you are human" }).click();
  await expect(
    page.getByRole("heading", { name: "Thanks, we've got it" }),
  ).toBeVisible();
  // Each send had its own token.
  const [first, second] = sent.map((body) => body.turnstileToken);
  expect(first).toMatch(/^token-/);
  expect(second).toMatch(/^token-/);
  expect(second).not.toBe(first);
  // The same answers, the same attempt: the server stores them once.
  expect(sent[0]?.attempt).toBeTruthy();
  expect(sent[1]?.attempt).toBe(sent[0]?.attempt);
});

test("a form deleted while it's filled in shows the Closed screen", async ({
  page,
}) => {
  await visit(page, {});
  await page.route(`**/api/forms/${form.id}/submissions`, (route) =>
    route.fulfill({
      status: 404,
      json: { error: { code: "NOT_FOUND", message: "No such form" } },
    }),
  );
  await page.goto("/draw");
  await page.getByLabel("Name").fill("Ada");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(
    page.getByRole("heading", { name: "This form is closed" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Try again" })).toHaveCount(0);
});

test("a closed form shows its designed Closed screen, with no way to send", async ({
  page,
}) => {
  await visit(page, {
    status: "closed",
    screens: { closed: designed("closed", "See you next year") },
  });
  await page.goto("/draw");
  await expect(
    page.getByRole("heading", { name: "See you next year" }),
  ).toBeVisible();
  await expect(page.getByText("Entries closed on Friday.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Send" })).toHaveCount(0);
  await expect(page.getByLabel("Name")).toHaveCount(0);
});

test("a form over its daily cap shows its Closed screen", async ({ page }) => {
  await visit(page, { full: true });
  await page.goto("/draw");
  await expect(
    page.getByRole("heading", { name: "This form is closed" }),
  ).toBeVisible();
  await expect(page.getByText("Entries closed on Friday.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Send" })).toHaveCount(0);
});

test("an admin designs the Thank you screen in the Build tab", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "The screen editor needs a wide screen",
  );
  await session(page, "admin");
  let screens: FormScreens = {};
  const saves: FormScreens[] = [];
  await page.route(`**/api/admin/forms/${form.id}`, (route) => {
    if (route.request().method() === "PATCH") {
      const body = route.request().postDataJSON() as { screens?: FormScreens };
      if (body.screens) {
        screens = body.screens;
        saves.push(body.screens);
      }
    }
    return route.fulfill({ json: { ...form, screens } });
  });

  await page.goto(`/admin/forms/${form.id}`);
  const switcher = page.getByRole("radiogroup", { name: "Screens" });
  await expect(switcher).toBeVisible();
  await switcher.getByRole("radio", { name: "Thank you" }).click();
  await expect(page).toHaveURL(/screen=success/);

  // The default, in the form's own words, until something changes.
  const style = page.getByRole("complementary", { name: "Style" });
  await expect(style.getByText("This is the default")).toBeVisible();
  const heading = page.getByRole("heading", { name: "Thanks, we've got it" });
  await expect(heading).toBeVisible();
  await heading.dblclick();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("You're in the draw");
  // Enter finishes a heading, as on a page.
  await page.keyboard.press("Enter");

  const headed = (text: string) =>
    Object.values(screens.success ?? {}).some(
      (item) => item.props.text === text,
    );
  await expect.poll(() => headed("You're in the draw")).toBe(true);
  // The other screens stay their defaults.
  expect(Object.keys(screens)).toEqual(["success"]);

  // Its form links offer only what Thank you can do.
  await page.getByRole("link", { name: "Send another" }).click();
  await style.getByRole("combobox", { name: "Form action" }).click();
  await expect(page.getByRole("option")).toHaveText(["Send another"]);
  await page.keyboard.press("Escape");

  // The Insert tab offers blocks for a form's column, not page sections.
  const blocks = page.getByRole("complementary", { name: "Layers and blocks" });
  await blocks.getByRole("tab", { name: "Insert" }).click();
  await expect(blocks.getByRole("button", { name: "Stack" })).toBeVisible();
  await expect(blocks.getByRole("button", { name: "Image" })).toBeVisible();
  await expect(blocks.getByRole("button", { name: "Section" })).toHaveCount(0);
  await expect(blocks.getByRole("heading", { name: "Sections" })).toHaveCount(
    0,
  );
  await expect(blocks.getByRole("heading", { name: "Testing" })).toHaveCount(0);

  // The other screens open in the same editor, from the form's wording.
  await switcher.getByRole("radio", { name: "Closed" }).click();
  await expect(
    page
      .getByRole("paragraph")
      .filter({ hasText: "Entries closed on Friday." }),
  ).toBeVisible();
  // Coming back keeps the screen's undo.
  await switcher.getByRole("radio", { name: "Thank you" }).click();
  await expect(
    page.getByRole("heading", { name: "You're in the draw" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(heading).toBeVisible();
  await expect.poll(() => headed("Thanks, we've got it")).toBe(true);
  // And Form is the field builder, as it was.
  await switcher.getByRole("radio", { name: "Form" }).click();
  await expect(page.getByRole("button", { name: "Edit Name" })).toBeVisible();
  expect(saves.length).toBeGreaterThan(0);
});

test("a screen the server refuses holds Publish back until a change saves", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "The screen editor needs a wide screen",
  );
  await session(page, "admin");
  let screens: FormScreens = {};
  let refuse = true;
  await page.route(`**/api/admin/forms/${form.id}`, (route) => {
    if (route.request().method() === "PATCH") {
      const body = route.request().postDataJSON() as { screens?: FormScreens };
      if (body.screens && refuse) {
        refuse = false;
        return route.fulfill({
          status: 400,
          json: {
            error: {
              code: "VALIDATION_ERROR",
              message: "A screen can hold up to 400 elements",
            },
          },
        });
      }
      if (body.screens) screens = body.screens;
    }
    return route.fulfill({ json: { ...form, screens, updatedAt: now } });
  });

  await page.goto(`/admin/forms/${form.id}?screen=success`);
  const publish = page.getByRole("button", { name: /^Publish/ });
  const heading = page.getByRole("heading", { name: "Thanks, we've got it" });
  await heading.dblclick();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("Refused");
  await page.keyboard.press("Enter");

  // The refusal says why, and Publish won't ship the version before it.
  await expect(
    page.getByRole("alert").filter({ hasText: "up to 400 elements" }),
  ).toBeVisible();
  await expect(publish).toBeDisabled();
  await expect(publish).toHaveAttribute(
    "title",
    "Your last change isn't saved. Fix it or undo it, then publish.",
  );

  // The next change saves (the refused screens aren't sent again on their
  // own), and Publish is back.
  await page.getByRole("heading", { name: "Refused" }).dblclick();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("Accepted");
  await page.keyboard.press("Enter");
  await expect
    .poll(() =>
      Object.values(screens.success ?? {}).some(
        (item) => item.props.text === "Accepted",
      ),
    )
    .toBe(true);
  await expect(publish).toBeEnabled();
});

test("Try it shows each screen: a failed send, Try again, Back to the answers and Closed", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "The builder's canvas needs a wide screen",
  );
  await session(page, "admin");
  let sends = 0;
  await page.route(`**/api/forms/${form.id}/submissions`, (route) => {
    sends += 1;
    return route.fulfill({ json: { ok: true, id: "sub_1" } });
  });
  await page.route(`**/api/admin/forms/${form.id}`, (route) =>
    route.fulfill({ json: form }),
  );

  await page.goto(`/admin/forms/${form.id}`);
  await page
    .getByRole("radiogroup", { name: "Canvas mode" })
    .getByRole("radio", { name: "Try it" })
    .click();
  const outcome = page.getByRole("radiogroup", { name: "Try it as" });
  await outcome.getByRole("radio", { name: "Send fails" }).click();
  // The visible form's field: the canvas behind it keeps its own, hidden.
  await page.getByRole("textbox", { name: "Name", exact: true }).fill("Ada");
  await page.getByRole("button", { name: "Send" }).click();
  const failed = page.getByRole("heading", {
    name: "Your answers weren't sent",
  });
  await expect(failed).toBeVisible();
  await expect(
    page.getByText("Preview: a failed send, so you can see this screen."),
  ).toBeVisible();
  // Try again fails again while it's set to; Back to the answers keeps them.
  await page.getByRole("link", { name: "Try again" }).click();
  await expect(failed).toBeVisible();
  await page.getByRole("link", { name: "Back to your answers" }).click();
  await expect(
    page.getByRole("textbox", { name: "Name", exact: true }),
  ).toHaveValue("Ada");

  await outcome.getByRole("radio", { name: "Sends" }).click();
  await page.getByRole("button", { name: "Send" }).click();
  await expect(
    page.getByRole("heading", { name: "Thanks, we've got it" }),
  ).toBeVisible();
  await expect(page.getByText("Preview: nothing was sent.")).toBeVisible();

  await outcome.getByRole("radio", { name: "Closed" }).click();
  await expect(
    page.getByRole("heading", { name: "This form is closed" }),
  ).toBeVisible();
  expect(sends).toBe(0);
});
