import { expect, type Page, test } from "@playwright/test";
import {
  defaultFormSettings,
  type FormDefinition,
  type FormDetail,
  type FormField,
  formFields,
  formQuestionCount,
  type Submission,
} from "@repo/contracts";

// A form's file upload field (PRD 75, part B), against a stubbed API: the
// visitor's upload control on a live page, the builder's settings and the
// inbox's links. Sniffing, limits, claims and the private downloads are
// tested against a database in apps/server (tests/integration/form-files.test.ts).
const now = "2026-11-30T10:00:00.000Z";
const fileField: FormField = {
  id: "fcv",
  key: "cv",
  type: "file",
  label: "Your CV",
  required: true,
  accept: ["pdf", "document"],
  maxSize: 1,
};
const definition: FormDefinition = {
  steps: [
    {
      id: "s1",
      fields: [
        { id: "fname", key: "name", type: "text", label: "Name" },
        fileField,
      ],
    },
  ],
  settings: defaultFormSettings,
};
const form: FormDetail = {
  id: "form_files",
  name: "Apply",
  slug: "apply",
  status: "live",
  unpublished: false,
  submissions: 1,
  newSubmissions: 0,
  lastSubmissionAt: now,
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
const fileId = "0123456789abcdef0123456789abcdef";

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

test("a visitor uploads a file with progress, can't send until it's done, and sends it", async ({
  page,
}) => {
  await session(page, null);
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: {
          page: {
            slug: "careers",
            title: "Careers",
            description: "Careers",
            content: {
              ROOT: node("Page", {}, null, ["form"]),
              form: node("Form", { formId: form.id, title: "Apply" }, "ROOT"),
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
        turnstileSiteKey: null,
      },
    }),
  );
  const uploads: { field: string | null; name: string | null }[] = [];
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/api\/forms\/form_files\/files\?/, async (route) => {
    const url = new URL(route.request().url());
    uploads.push({
      field: url.searchParams.get("field"),
      name: url.searchParams.get("name"),
    });
    await held;
    await route.fulfill({
      json: {
        id: fileId,
        name: "My CV.pdf",
        type: "application/pdf",
        size: 19,
      },
    });
  });
  const sent: unknown[] = [];
  await page.route(`**/api/forms/${form.id}/submissions`, (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({ json: { ok: true, id: "sub_1" } });
  });

  await page.goto("/careers");
  const input = page.getByLabel("Your CV");
  await expect(page.getByText("Choose a file")).toBeVisible();
  await expect(
    page.getByText("PDF or Word, Excel or PowerPoint, up to 1 MB."),
  ).toBeVisible();
  await page.getByLabel("Name").fill("Ada");

  // Sending without the file says what's missing.
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Add a file")).toBeVisible();

  // The wrong type and too big are refused before anything uploads.
  await input.setInputFiles({
    name: "photo.png",
    mimeType: "image/png",
    buffer: Buffer.from("png"),
  });
  // The list shows why; a screen reader hears it once.
  const listed = (text: string | RegExp) =>
    page.getByRole("listitem").filter({ hasText: text });
  await expect(
    listed("This form doesn't take this type of file."),
  ).toBeVisible();
  await input.setInputFiles({
    name: "huge.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.alloc(2 * 1024 * 1024, 1),
  });
  await expect(listed(/files can be up to 1 MB/)).toBeVisible();
  expect(uploads).toHaveLength(0);

  await input.setInputFiles({
    name: "My CV.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.7 a small CV"),
  });
  await expect(page.getByRole("progressbar")).toBeVisible();
  const uploading = page.getByRole("button", { name: "Uploading…" });
  await expect(uploading).toBeDisabled();
  await expect(page.getByText("Add a file")).toHaveCount(0);
  // The refused files make way for the one that's uploading.
  await expect(listed("huge.pdf")).toHaveCount(0);
  release();
  await expect(page.getByRole("progressbar")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Remove My CV.pdf" }),
  ).toBeVisible();
  // One file fills this field, so the drop zone steps aside.
  await expect(page.getByText("Choose a file")).toHaveCount(0);
  // WebKit doesn't hand a file body to the route, so only the query is read.
  expect(uploads).toEqual([{ field: "cv", name: "My CV.pdf" }]);

  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("status")).toBeVisible();
  expect(sent).toHaveLength(1);
  expect((sent[0] as { answers: unknown }).answers).toEqual({
    name: "Ada",
    cv: [fileId],
  });
});

test("a visitor removes an upload and picks another", async ({ page }) => {
  await session(page, null);
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: {
          page: {
            slug: "careers",
            title: "Careers",
            description: "Careers",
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
        turnstileSiteKey: null,
      },
    }),
  );
  let count = 0;
  await page.route(/\/api\/forms\/form_files\/files\?/, (route) => {
    count += 1;
    const name = new URL(route.request().url()).searchParams.get("name");
    return route.fulfill({
      json: {
        id: String(count).repeat(32),
        name,
        type: "application/pdf",
        size: 10,
      },
    });
  });
  const sent: unknown[] = [];
  await page.route(`**/api/forms/${form.id}/submissions`, (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({ json: { ok: true, id: "sub_1" } });
  });

  await page.goto("/careers");
  const input = page.getByLabel("Your CV");
  await input.setInputFiles({
    name: "old.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.7 old"),
  });
  await page.getByRole("button", { name: "Remove old.pdf" }).click();
  await expect(page.getByRole("listitem")).toHaveCount(0);
  // Focus goes back to the picker, which is back now there's room.
  await expect(page.getByLabel("Your CV")).toBeFocused();
  await expect(page.getByText("old.pdf removed.")).toBeAttached();
  await input.setInputFiles({
    name: "new.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.7 new"),
  });
  await expect(
    page.getByRole("button", { name: "Remove new.pdf" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("status")).toBeVisible();
  expect((sent[0] as { answers: unknown }).answers).toEqual({
    cv: ["2".repeat(32)],
  });
});

async function stubInbox(page: Page, role: "admin" | "viewer") {
  await session(page, role);
  const submission: Submission = {
    id: "sub_files",
    formId: form.id,
    status: "read",
    starred: false,
    email: null,
    answers: { name: "Ada", cv: [`${fileId}/My CV.pdf`] },
    context: {
      page: "/careers",
      title: "Careers",
      referrer: null,
      utm: {},
      clickIds: {},
      firstTouch: null,
      locale: "en-GB",
      device: "desktop",
      country: null,
      variants: [],
      userId: null,
      userEmail: null,
      spamReason: null,
    },
    createdAt: now,
  };
  const base = `**/api/admin/forms/${form.id}`;
  await page.route(base, (route) => route.fulfill({ json: form }));
  await page.route(`${base}/submissions?*`, (route) =>
    route.fulfill({
      json: {
        submissions: [submission],
        fields: formFields(definition),
        counts: { inbox: 1, all: 1 },
        total: 1,
        page: 1,
        pageSize: 25,
      },
    }),
  );
  await page.route(`${base}/submissions/${submission.id}`, (route) =>
    route.fulfill({ json: submission }),
  );
  await page.route(`${base}/submissions/${submission.id}/deliveries`, (route) =>
    route.fulfill({ json: { deliveries: [] } }),
  );
  await page.goto(
    `/admin/forms/${form.id}?tab=submissions&open=${submission.id}`,
  );
}

test("the inbox links each sent file to its private download", async ({
  page,
}) => {
  await stubInbox(page, "admin");
  const link = page.getByRole("link", { name: "My CV.pdf" });
  await expect(link).toHaveAttribute(
    "href",
    `/api/admin/forms/${form.id}/files/${fileId}`,
  );
});

test("a viewer sees a sent file's name but can't open it", async ({ page }) => {
  await stubInbox(page, "viewer");
  await expect(
    page.getByText("Only admins can open files visitors send."),
  ).toBeVisible();
  await expect(page.getByText("My CV.pdf").first()).toBeVisible();
  await expect(page.getByRole("link", { name: "My CV.pdf" })).toHaveCount(0);
});

test("the builder sets which files a field takes and shows visitors' hint", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "The builder is a desktop tool");
  await session(page, "admin");
  let draft = definition;
  await page.route(`**/api/admin/forms/${form.id}`, (route) => {
    if (route.request().method() === "PATCH") {
      const body = route.request().postDataJSON() as {
        draft?: FormDefinition;
      };
      if (body.draft) draft = body.draft;
    }
    return route.fulfill({ json: { ...form, draft } });
  });
  await page.goto(`/admin/forms/${form.id}`);
  await page.getByRole("button", { name: "Edit Your CV" }).click();
  await expect(
    page.getByText(
      "Visitors see: PDF or Word, Excel or PowerPoint, up to 1 MB.",
      { exact: false },
    ),
  ).toBeVisible();
  await page.getByRole("switch", { name: "Images" }).click();
  await page.getByRole("spinbutton", { name: "Number of files" }).fill("3");
  await expect(
    page.getByText(
      "Visitors see: Up to 3 files: JPEG, PNG, WebP, GIF, AVIF or HEIC, PDF or Word, Excel or PowerPoint, up to 1 MB each.",
      { exact: false },
    ),
  ).toBeVisible();
  await expect
    .poll(() => {
      const field = formFields(draft).find((item) => item.key === "cv");
      return { accept: field?.accept, max: field?.max };
    })
    .toEqual({ accept: undefined, max: 3 });
});
