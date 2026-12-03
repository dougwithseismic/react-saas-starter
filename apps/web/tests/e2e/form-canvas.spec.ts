import { expect, type Page, test } from "@playwright/test";
import {
  defaultFormSettings,
  type FormDefinition,
  type FormDetail,
  type FormLayout,
  type FormUpdate,
  layoutFromDefinition,
  type PageContent,
  type PublicForm,
} from "@repo/contracts";

// The Form screen built like a page (PRD 87, part B), against a stubbed
// API: an admin lays blocks out between the fields on the canvas, on a wide
// screen and on a phone, and a visitor meets them in their places. The
// layout's storage, checks and reconciling are tested against a database in
// apps/server (tests/integration/form-layout.test.ts).
const now = "2026-11-30T10:00:00.000Z";
const definition: FormDefinition = {
  steps: [
    {
      id: "s1",
      fields: [
        { id: "fname", key: "name", type: "text", label: "Name" },
        { id: "femail", key: "email", type: "email", label: "Email" },
      ],
    },
  ],
  settings: defaultFormSettings,
};
const form: FormDetail = {
  id: "form_canvas",
  name: "Book a visit",
  slug: "visit",
  status: "draft",
  unpublished: true,
  submissions: 0,
  newSubmissions: 0,
  lastSubmissionAt: null,
  updatedAt: now,
  publishedAt: null,
  fields: 2,
  draft: definition,
  published: null,
  screens: {},
  publishedScreens: {},
  layout: null,
  publishedLayout: null,
  pages: [],
};

const node = (
  resolvedName: string,
  props: Record<string, unknown>,
  parent: string | null,
  nodes: string[] = [],
) => ({
  type: { resolvedName },
  isCanvas: nodes.length > 0 || parent === null,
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

/** The admin API for the form: each save is kept and answered back. */
async function stubAdmin(
  page: Page,
  role: "admin" | "viewer" = "admin",
  start: FormDetail = form,
) {
  await session(page, role);
  let saved = start;
  const patches: FormUpdate[] = [];
  await page.route(`**/api/admin/forms/${form.id}`, (route) => {
    if (route.request().method() === "PATCH") {
      const body = route.request().postDataJSON() as FormUpdate;
      patches.push(body);
      saved = {
        ...saved,
        ...(body.draft && { draft: body.draft }),
        ...(body.layout && { layout: body.layout }),
      };
    }
    return route.fulfill({ json: saved });
  });
  return {
    /** The last saved draft's field labels and the step's layout, by kind. */
    last: () => {
      const fields = saved.draft.steps[0]?.fields ?? [];
      const layout = (saved.layout ?? {}) as PageContent;
      // The layout keeps a field's id; its label is in the definition.
      const labelOf = (id: unknown) =>
        fields.find((field) => field.id === id)?.label;
      return {
        labels: fields.map((field) => field.label),
        blocks: (layout["step-s1"]?.nodes ?? []).map((id) => {
          const item = layout[id];
          const name: string | undefined = item?.type.resolvedName;
          return name === "FormField"
            ? `field:${labelOf(item?.props.fieldId)}`
            : name;
        }),
      };
    },
    patches,
    /** Someone else saves the form: the next read has their version. */
    elsewhere: (change: Partial<FormDetail>) => {
      saved = { ...saved, ...change };
    },
  };
}

test("an admin lays a block out between two fields, adds a field and deletes it", async ({
  page,
}) => {
  const phone = test.info().project.name !== "desktop";
  const api = await stubAdmin(page);
  await page.goto(`/admin/forms/${form.id}`);
  const blocks = page.getByRole("complementary", { name: "Layers and blocks" });
  const settings = page.getByRole("complementary", { name: "Settings" });
  const label = settings.getByRole("textbox", { name: "Label", exact: true });
  // On a phone the panels open over the canvas, one at a time.
  const openBlocks = async () => {
    if (phone)
      await page
        .getByRole("button", { name: "Layers and blocks panel" })
        .click();
    await expect(blocks).toBeVisible();
  };

  // A field on the canvas opens its settings.
  await page.getByRole("button", { name: "Edit Name" }).click();
  await expect(label).toHaveValue("Name");

  // A page block goes in right after the selected field.
  await openBlocks();
  await blocks.getByRole("tab", { name: "Insert" }).click();
  await blocks.getByRole("button", { name: "Text", exact: true }).click();
  await expect(
    page
      .getByRole("region", { name: "The form's questions" })
      .getByText("Write something here."),
  ).toBeVisible();
  await expect
    .poll(() => api.last().blocks)
    .toEqual(["field:Name", "Text", "field:Email"]);

  // A field from Insert goes after the selection, and joins the form.
  await openBlocks();
  await blocks.getByRole("button", { name: "Phone" }).click();
  await expect(label).toHaveValue("Phone");
  await label.fill("Your phone");
  await expect
    .poll(() => api.last())
    .toEqual({
      labels: ["Name", "Your phone", "Email"],
      blocks: ["field:Name", "Text", "field:Your phone", "field:Email"],
    });

  // Deleting the field takes it out of the form; undo brings it back.
  if (phone) await page.getByRole("button", { name: "Settings panel" }).click();
  await page.getByRole("button", { name: "Edit Your phone" }).click();
  await page.keyboard.press("Backspace");
  await expect(
    page.getByRole("button", { name: "Edit Your phone" }),
  ).toHaveCount(0);
  await expect
    .poll(() => api.last())
    .toEqual({
      labels: ["Name", "Email"],
      blocks: ["field:Name", "Text", "field:Email"],
    });
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(
    page.getByRole("button", { name: "Edit Your phone" }),
  ).toBeVisible();
  await expect
    .poll(() => api.last().labels)
    .toEqual(["Name", "Your phone", "Email"]);
  // Every save carried the definition and the layout it came from.
  for (const patch of api.patches) {
    expect(patch.draft).toBeTruthy();
    expect(patch.layout).toBeTruthy();
  }
});

test("the starter's Which best describes you? saves to the visitor's record until turned off", async ({
  page,
}) => {
  const api = await stubAdmin(page, "admin", {
    ...form,
    draft: {
      ...definition,
      steps: [
        {
          id: "s1",
          fields: [
            {
              id: "frole",
              key: "role",
              type: "radio",
              label: "Which best describes you?",
              audience: true,
              options: [
                { label: "Founder", value: "founder" },
                { label: "Marketing", value: "marketing" },
              ],
            },
          ],
        },
      ],
    },
  });
  await page.goto(`/admin/forms/${form.id}`);
  await page
    .getByRole("button", { name: "Edit Which best describes you?" })
    .click();
  const settings = page.getByRole("complementary", { name: "Settings" });
  const save = settings.getByRole("switch", { name: "Remember" });
  // On as the starter made it, and says where it shows.
  await expect(save).toBeChecked();
  await expect(
    settings.getByText(/Saved as “role” on the visitor's record/),
  ).toBeVisible();
  await save.click();
  await expect(settings.getByText("Kept with the answers only.")).toBeVisible();
  await expect
    .poll(() => api.patches.at(-1)?.draft?.steps[0]?.fields[0]?.audience)
    .toBe(false);
});

test("a viewer sees the form's canvas but can't change it", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "The panels sit beside the canvas on a wide screen",
  );
  const [name, email] = definition.steps[0]?.fields ?? [];
  if (!name || !email) throw new Error("No fields");
  const api = await stubAdmin(page, "viewer", {
    ...form,
    draft: {
      ...definition,
      steps: [{ id: "s1", fields: [{ ...name, required: true }, email] }],
    },
    layout: designed(),
  });
  await page.goto(`/admin/forms/${form.id}`);
  const blocks = page.getByRole("complementary", { name: "Layers and blocks" });
  const layers = blocks.getByRole("navigation", { name: "Layers" });
  await expect(blocks.getByRole("tab", { name: "Layers" })).toBeVisible();
  await expect(blocks.getByRole("tab", { name: "Insert" })).toHaveCount(0);
  // Layers marks a required field, and finds layers without moving them.
  await expect(layers.getByRole("button", { name: /Required/ })).toHaveCount(1);
  await expect(blocks.getByText("Drag a layer")).toHaveCount(0);
  const note = layers.getByRole("button", { name: /We only use it/ });
  await expect(note).toHaveAttribute("draggable", "false");

  await page.getByRole("button", { name: "Edit Name" }).click();
  const settings = page.getByRole("complementary", { name: "Settings" });
  await expect(
    settings.getByRole("textbox", { name: "Label", exact: true }),
  ).toBeDisabled();
  await page.keyboard.press("Backspace");
  await expect(page.getByRole("button", { name: "Edit Name" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);

  // A block's settings show, and none of them change.
  await note.click();
  await expect(settings.locator("fieldset[disabled]")).toHaveCount(1);
  for (const control of await settings
    .locator("fieldset")
    .getByRole("textbox")
    .all())
    await expect(control).toBeDisabled();
  expect(api.patches).toHaveLength(0);
});

test("an edit elsewhere stops the canvas saving over it, and offers a reload", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "One screen size shows the save state",
  );
  await page.clock.install({ time: new Date(now) });
  const api = await stubAdmin(page);
  await page.goto(`/admin/forms/${form.id}`);
  await expect(page.getByRole("button", { name: "Edit Name" })).toBeVisible();
  // An agent saves the form; this tab reads it back when it's next looked at.
  api.elsewhere({ updatedAt: "2026-11-30T10:05:00.000Z" });
  await page.clock.fastForward("00:45");
  await page.evaluate(() =>
    window.dispatchEvent(new Event("visibilitychange")),
  );
  await expect(
    page.getByText(
      "Someone else changed this form. Reload to see their version.",
    ),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Reload" })).toBeVisible();
  // A change after it stays here instead of overwriting theirs.
  await page.getByRole("button", { name: "Edit Name" }).click();
  await page
    .getByRole("complementary", { name: "Settings" })
    .getByRole("textbox", { name: "Label", exact: true })
    .fill("Full name");
  await page.clock.runFor(2000);
  expect(api.patches).toHaveLength(0);
});

test("a field let go in columns stays put, and says where fields go", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "Dragging between the panels and the canvas is a wide-screen move",
  );
  // Columns tall enough to let go inside, not on their edge (which drops
  // into the step around them, as the editor does on a page).
  const layout = designed() as unknown as PageContent;
  Object.assign(layout.left?.props ?? {}, {
    text: "Doors open at nine. Come in by the side gate, past the café, and up the stairs to the first floor, where the team will meet you.",
  });
  const api = await stubAdmin(page, "admin", {
    ...form,
    layout: layout as unknown as FormLayout,
  });
  await page.goto(`/admin/forms/${form.id}`);
  const columns = page
    .getByRole("region", { name: "The form's questions" })
    .getByText("Doors open at nine.");
  const refused = page
    .locator("[data-sonner-toast]")
    .filter({ hasText: "Fields sit directly in a step; set Width to Half" });

  // A field on the canvas, and a new one from Insert.
  await page.getByRole("button", { name: "Edit Email" }).dragTo(columns);
  await expect(refused).toHaveCount(1);
  const blocks = page.getByRole("complementary", { name: "Layers and blocks" });
  await blocks.getByRole("tab", { name: "Insert" }).click();
  await blocks.getByRole("button", { name: "Phone" }).dragTo(columns);
  await expect(refused).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Edit Phone" })).toHaveCount(0);
  expect(api.patches).toHaveLength(0);
});

/** The form's layout with a note after the name, and two columns after it. */
function designed(): FormLayout {
  const layout = structuredClone(
    layoutFromDefinition(definition),
  ) as unknown as PageContent;
  const step = layout["step-s1"];
  if (!step) throw new Error("No step");
  Object.assign(layout, {
    note: node("Text", { text: "We only use it to confirm." }, "step-s1"),
    cols: node(
      "Stack",
      { style: { desktop: { flexDirection: "row", gap: 24 } } },
      "step-s1",
      ["left", "right"],
    ),
    left: node("Text", { text: "Doors open at nine." }, "cols"),
    right: node("Text", { text: "Parking is free." }, "cols"),
  });
  step.nodes = ["field-fname", "note", "field-femail", "cols"];
  return layout as unknown as FormLayout;
}

test("a visitor meets the blocks between the fields, and the answers send", async ({
  page,
}) => {
  await session(page, null);
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: {
          page: {
            slug: "visit",
            title: "Visit",
            description: "Visit",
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
        layout: designed(),
        full: false,
        turnstileSiteKey: null,
      } satisfies PublicForm,
    }),
  );
  const sent: { answers?: unknown }[] = [];
  await page.route(`**/api/forms/${form.id}/submissions`, (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({ json: { ok: true, id: "sub_1" } });
  });

  await page.goto("/visit");
  const name = page.getByLabel("Name");
  const note = page.getByText("We only use it to confirm.");
  const email = page.getByLabel("Email");
  const doors = page.getByText("Doors open at nine.");
  await expect(note).toBeVisible();
  await expect(doors).toBeVisible();
  await expect(page.getByText("Parking is free.")).toBeVisible();
  // In their places, top to bottom.
  const top = async (locator: typeof note) =>
    (await locator.boundingBox())?.y ?? Number.NaN;
  const order = [await top(name), await top(note), await top(email)];
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(await top(doors)).toBeGreaterThan(await top(email));

  await name.fill("Ada");
  await email.fill("ada@example.com");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(
    page.getByRole("heading", { name: "Thanks, we've got it" }),
  ).toBeVisible();
  expect(sent).toHaveLength(1);
  expect(sent[0]?.answers).toEqual({ name: "Ada", email: "ada@example.com" });
});
