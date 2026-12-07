import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  type PageContent,
  type PageExperiment,
  starterPageContent,
} from "@repo/contracts";

// The test preview bar on the live site (PRD 84). The API is stubbed: the
// server's side (admins only, never counted) is tested in apps/server.
const now = "2026-11-20T10:00:00.000Z";
const runtimeErrors = new WeakMap<BrowserPage, string[]>();
test.afterEach(async ({ page }) => {
  expect(runtimeErrors.get(page) ?? []).toEqual([]);
});
test.beforeEach(async ({ page }) => {
  // What the site page reads in passing. Left to the dev server's proxy they
  // fail slowly, and a test's next visit cancels the one still in flight,
  // which WebKit reports as a page error ("… due to access control checks").
  await page.route("**/api/site/status*", (route) =>
    route.fulfill({ json: { mode: "live", closed: false } }),
  );
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  await page.route("**/api/community/notifications/count", (route) =>
    route.fulfill({ json: { unread: 0, active: false } }),
  );
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages: [], folderPasswords: [] } }),
  );
  await page.route("**/api/vitals", (route) => route.fulfill({ status: 204 }));
  const errors: string[] = [];
  runtimeErrors.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      !message.text().startsWith("Failed to load resource:")
    )
      errors.push(message.text());
  });
});

async function signedIn(page: BrowserPage, role: "admin" | null) {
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

/** A section test in the page: Control's heading, or B's heading and button. */
function splitContent(): PageContent {
  const node = (
    resolvedName: string,
    props: Record<string, unknown>,
    parent: string | null,
    nodes: string[] = [],
    linkedNodes: Record<string, string> = {},
  ) => ({
    type: { resolvedName },
    isCanvas: nodes.length > 0 || resolvedName === "SplitArm",
    props,
    displayName: resolvedName,
    custom: {},
    hidden: false,
    nodes,
    linkedNodes,
    parent,
  });
  return {
    ROOT: node("Page", {}, null, ["split"]),
    split: node(
      "SplitTest",
      {
        experimentId: "exp_block",
        arms: [
          { key: "a", name: "Control" },
          { key: "b", name: "Shorter" },
        ],
      },
      "ROOT",
      [],
      { "arm-a": "armA", "arm-b": "armB" },
    ),
    armA: node("SplitArm", {}, "split", ["textA"]),
    textA: node("Text", { text: "Start your trial", tag: "h1" }, "armA"),
    armB: node("SplitArm", {}, "split", ["textB"]),
    textB: node("Text", { text: "Ship this week", tag: "h1" }, "armB"),
  } as PageContent;
}

const pageTest: PageExperiment = {
  id: "exp_page",
  name: "Pricing headline",
  kind: "page",
  status: "running",
  variants: [
    { key: "a", name: "Control", content: null },
    {
      key: "b",
      name: "Simpler",
      content: starterPageContent("Pricing, simply"),
    },
  ],
};
const blockTest: PageExperiment = {
  id: "exp_block",
  name: "Hero copy",
  kind: "block",
  status: "draft",
  variants: [
    { key: "a", name: "Control", content: null },
    { key: "b", name: "Shorter", content: null },
  ],
};

/**
 * A published pricing page with these tests on it. The assignment answers
 * the variant an admin previews, else the control, as the server does.
 */
async function pricingPage(
  page: BrowserPage,
  {
    content,
    tests,
    listed = tests.map((item) => item.id),
  }: { content: PageContent; tests: PageExperiment[]; listed?: string[] },
) {
  const onPage: string[] = [];
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: {
          page: {
            slug: "pricing",
            title: "Pricing",
            description: "",
            content,
            publishedAt: now,
          },
          header: null,
          footer: null,
          experiments: listed,
        },
      }),
  );
  await page.route("**/api/experiments/assign", (route) => {
    const body = route.request().postDataJSON() as {
      experimentIds: string[];
      preview?: Record<string, string>;
    };
    route.fulfill({
      json: {
        assignments: body.experimentIds.flatMap((id) => {
          const found = tests.find((item) => item.id === id);
          if (!found) return [];
          const key = body.preview?.[id] ?? "a";
          return [
            {
              experimentId: id,
              kind: found.kind,
              variantId: `var_${key}`,
              key,
              content:
                found.variants.find((variant) => variant.key === key)
                  ?.content ?? null,
              goal: null,
            },
          ];
        }),
      },
    });
  });
  await page.route("**/api/admin/experiments/on-page*", (route) => {
    onPage.push(new URL(route.request().url()).searchParams.get("slug") ?? "");
    return route.fulfill({ json: { experiments: tests } });
  });
  return onPage;
}

test("an admin steps through a page test's variants and its changes", async ({
  page,
}) => {
  await signedIn(page, "admin");
  const asked = await pricingPage(page, {
    content: starterPageContent("Pricing"),
    tests: [pageTest],
  });
  await page.goto("/pricing");
  const bar = page.getByRole("toolbar", { name: "Tests on this page" });
  await expect(bar.getByText("Pricing headline")).toBeVisible();
  // Development's strict mode can ask twice; it's always this page.
  expect([...new Set(asked)]).toEqual(["pricing"]);
  const variants = bar.getByRole("radiogroup", {
    name: "Variants of Pricing headline",
  });
  await expect(variants.getByRole("radio")).toHaveText(["Control", "Simpler"]);
  await expect(variants.getByRole("radio", { checked: true })).toHaveCount(0);

  // Choosing a variant shows it in place, from the address.
  await variants.getByRole("radio", { name: "Simpler" }).click();
  await expect(page).toHaveURL(/[?&]experiment=exp_page&variant=b/);
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toHaveText("Pricing, simply");
  // Only the heading differs from the control, and it's marked.
  await expect(heading).toHaveAttribute("data-preview-change", "changed");
  await expect(page.locator("[data-preview-change]")).toHaveCount(1);
  await expect(bar.getByRole("button", { name: "Change 1/1" })).toBeVisible();
  await expect(
    page.getByRole("status").filter({ hasText: "Showing" }),
  ).toHaveText("Showing Simpler of Pricing headline: 1 block changed");

  // A reload keeps the preview.
  await page.reload();
  await expect(heading).toHaveText("Pricing, simply");
  await expect(
    variants.getByRole("radio", { name: "Simpler", checked: true }),
  ).toBeVisible();

  // The control marks where the test changes the page.
  await variants.getByRole("radio", { name: "Control" }).click();
  await expect(heading).toHaveText("Pricing");
  await expect(heading).toHaveAttribute("data-preview-change", "tested");

  // Escape in the bar goes back to what visitors see.
  await variants.getByRole("radio", { name: "Control" }).press("Escape");
  await expect(page).not.toHaveURL(/experiment=/);
  await expect(page.locator("[data-preview-change]")).toHaveCount(0);
  await expect(
    bar.getByRole("button", { name: "Back to what visitors see" }),
  ).toHaveCount(0);
});

test("arrow keys move between variants and the arrows between tests", async ({
  page,
}) => {
  await signedIn(page, "admin");
  await pricingPage(page, {
    content: splitContent(),
    tests: [blockTest, pageTest],
    // A draft isn't listed on the page; the admin's list has it.
    listed: ["exp_page"],
  });
  await page.goto("/pricing");
  const bar = page.getByRole("toolbar", { name: "Tests on this page" });
  await expect(bar.getByText("Hero copy")).toBeVisible();
  await expect(bar.getByText("Draft")).toBeVisible();
  await expect(bar.getByText("1 of 2")).toBeVisible();

  const variants = bar.getByRole("radiogroup", {
    name: "Variants of Hero copy",
  });
  await variants.getByRole("radio", { name: "Control" }).click();
  await expect(page).toHaveURL(/experiment=exp_block&variant=a/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Start your trial",
  );
  // The arm shown is what the test changes.
  await expect(page.locator('[data-preview-change="tested"]')).toHaveCount(1);
  await page.keyboard.press("ArrowRight");
  await expect(page).toHaveURL(/experiment=exp_block&variant=b/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Ship this week",
  );
  await expect(page.locator('[data-preview-change="changed"]')).toHaveCount(1);
  await expect(
    variants.getByRole("radio", { name: "Shorter", checked: true }),
  ).toBeFocused();

  // The next test carries on previewing, from its control.
  await bar.getByRole("button", { name: "Next test" }).click();
  await expect(bar.getByText("Pricing headline")).toBeVisible();
  await expect(page).toHaveURL(/experiment=exp_page&variant=a/);
  await bar.getByRole("button", { name: "Back to what visitors see" }).click();
  await expect(page).not.toHaveURL(/experiment=/);
});

test("a draft test's variant shows library images with their sizes", async ({
  page,
}) => {
  // The page's own entries cover running and paused tests only (PRD 75):
  // previewing a draft's variant fetches its images' entries as they show.
  const photoId = "e".repeat(32);
  const pictured = starterPageContent("Pricing, pictured");
  pictured.photo = {
    type: { resolvedName: "Image" },
    isCanvas: false,
    props: { src: `/media/${photoId}/original.jpg`, alt: "" },
    displayName: "Image",
    custom: {},
    hidden: false,
    nodes: [],
    linkedNodes: {},
    parent: "hero",
  };
  pictured.hero?.nodes.push("photo");
  const draft: PageExperiment = {
    id: "exp_photo",
    name: "Pricing photo",
    kind: "page",
    status: "draft",
    variants: [
      { key: "a", name: "Control", content: null },
      { key: "b", name: "Pictured", content: pictured },
    ],
  };
  const asked: string[] = [];
  const visit = async (role: "admin" | null) => {
    await signedIn(page, role);
    await pricingPage(page, {
      content: starterPageContent("Pricing"),
      tests: [draft],
      listed: [],
    });
    await page.route(
      (url) => url.pathname.startsWith("/media/"),
      (route) => route.fulfill({ status: 404 }),
    );
    await page.route("**/api/admin/media/manifest*", (route) => {
      asked.push(new URL(route.request().url()).searchParams.get("ids") ?? "");
      return route.fulfill({
        json: {
          [photoId]: {
            width: 2400,
            height: 1600,
            alt: "The team on the office steps",
            focus: null,
            placeholder: null,
            color: null,
            src: `/media/${photoId}/1920.webp?v=0a1b2c3d`,
            srcset: [320, 640, 960, 1280, 1920]
              .map((w) => `/media/${photoId}/${w}.webp?v=0a1b2c3d ${w}w`)
              .join(", "),
          },
        },
      });
    });
    await page.goto("/pricing?experiment=exp_photo&variant=b");
    return page.locator(`img[src*="/media/${photoId}/"]`);
  };

  const photo = await visit("admin");
  await expect(photo).toHaveAttribute("srcset", /320\.webp\?v=0a1b2c3d 320w/);
  await expect(photo).toHaveAttribute("width", "2400");
  await expect(photo).toHaveAttribute("alt", "The team on the office steps");
  expect([...new Set(asked)]).toEqual([photoId]);

  // Anyone else never asks the admin route (the server shows them no
  // preview; this stub does, to prove it).
  asked.length = 0;
  const shown = await visit(null);
  await expect(shown).toHaveAttribute("src", `/media/${photoId}/original.jpg`);
  await expect(shown).not.toHaveAttribute("srcset", /.+/);
  expect(asked).toEqual([]);
});

test("visitors get no preview bar and never load it", async ({ page }) => {
  await signedIn(page, null);
  const asked = await pricingPage(page, {
    content: starterPageContent("Pricing"),
    tests: [pageTest],
  });
  const loaded: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("preview-bar")) loaded.push(request.url());
  });
  await page.goto("/pricing");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Pricing");
  await expect(
    page.getByRole("toolbar", { name: "Tests on this page" }),
  ).toHaveCount(0);
  expect(asked).toEqual([]);
  expect(loaded).toEqual([]);
  await expect(page.locator("[data-preview-change]")).toHaveCount(0);
});
