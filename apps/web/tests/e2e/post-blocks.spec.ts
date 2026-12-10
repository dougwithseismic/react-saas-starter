import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  newsletterPageSlugs,
  type PageContent,
  type PostPagePreview,
  type PublicPost,
  paywallBreakLine,
  type SiteNewsletter,
  type SitePage,
  siteTemplate,
  templateContent,
} from "@repo/contracts";
import { stubShell } from "./shell";

// The newsletter's Post page designed like any page (PRD 156, part B),
// against a stubbed API. The template's Post page is built from the post's
// fields and the Post blocks (Topics, Authors, Post body, Comments): a visitor reads
// the title, subtitle, byline, cover and free part filled in, then the
// paywall, with none of the paid words; a post with no subtitle, cover or
// topics leaves those out. In the editor the Post page previews any post,
// drafts too, never with its paid part; a layer the previewed post leaves
// empty shows faded with why; Insert field lists the post's fields with its
// values, and Insert has the Post blocks in a Post group.
const now = "2026-12-10T10:00:00.000Z";

/** Words only paid subscribers read: never on the page, nor in the editor. */
const paidWords = "The sheet we fill in before any price change";

const errorsOf = new WeakMap<BrowserPage, string[]>();
test.beforeEach(async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 });
  const errors: string[] = [];
  errorsOf.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
});
test.afterEach(async ({ page }) => {
  expect(errorsOf.get(page) ?? []).toEqual([]);
});

/** Two authors, a topic, a cover and a sealed paid part. */
const pricing: PublicPost = {
  id: "post_pricing",
  slug: "pricing-that-pays",
  title: "Pricing that pays for itself",
  subtitle: "Three pricing pages and the one that won.",
  cover: { src: "/site/post-a.webp", alt: "Two people at a table" },
  authors: [
    {
      slug: "robin-hale",
      name: "Robin Hale",
      role: "Founder",
      photoUrl: "",
      bio: "Robin writes about pricing.",
    },
    { slug: "maya-osei", name: "Maya Osei", role: "Growth", photoUrl: "" },
  ],
  topics: [{ slug: "pricing", name: "Pricing" }],
  publishedAt: "2026-11-24T09:00:00.000Z",
  paid: true,
  readingMinutes: 4,
  body: "We changed the **pricing page** three times.",
  paidBody: null,
  sealed: { rule: { paid: true }, paywall: "" },
  updatedAt: now,
  seoTitle: "",
  seoDescription: "",
  poll: null,
};

/** A draft with only a title and words. */
const bare: PublicPost = {
  ...pricing,
  id: "post_bare",
  slug: "a-bare-draft",
  title: "A bare draft",
  subtitle: "",
  cover: null,
  authors: [],
  topics: [],
  publishedAt: "2026-12-02T09:00:00.000Z",
  paid: false,
  readingMinutes: 1,
  body: "Just words, nothing else.",
  sealed: null,
};

const postPage = (() => {
  const found = siteTemplate.find(
    (each) => each.slug === newsletterPageSlugs.post,
  );
  if (!found) throw new Error("No Post page in the template");
  return found;
})();

const sitePage = (post: PublicPost): SitePage => ({
  page: {
    slug: postPage.slug,
    title: postPage.title,
    description: postPage.description,
    content: templateContent(postPage),
    publishedAt: now,
  },
  header: null,
  footer: null,
  path: `/newsletter/${post.slug}`,
  newsletter: { kind: "post", post, preview: false } satisfies SiteNewsletter,
});

/** A signed-out visitor: each post's page is the template's. */
async function visit(page: BrowserPage) {
  await page
    .context()
    .route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/comments/**", (route) =>
    route.fulfill({ status: 404, json: { message: "Not stubbed" } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) => {
      const path = new URL(route.request().url()).searchParams.get("path");
      const post = [pricing, bare].find(
        (each) => path === `/newsletter/${each.slug}`,
      );
      return post
        ? route.fulfill({ json: sitePage(post) })
        : route.fulfill({ status: 404, json: { error: "Not found" } });
    },
  );
}

const noSideScroll = (page: BrowserPage) =>
  page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth,
  );

test("the template's Post page fills in from the post and leaves out what it lacks", async ({
  page,
}) => {
  await visit(page);
  await page.goto(`/newsletter/${pricing.slug}`);
  await expect(
    page.getByRole("heading", { level: 1, name: pricing.title }),
  ).toBeVisible();
  await expect(page.getByText(pricing.subtitle)).toBeVisible();
  await expect(
    page.getByRole("list", { name: "Topics" }).getByRole("link"),
  ).toHaveAttribute("href", "/newsletter?topic=pricing");
  await expect(page.getByRole("link", { name: "Robin Hale" })).toHaveAttribute(
    "href",
    "/authors/robin-hale",
  );
  await expect(page.getByRole("link", { name: "Maya Osei" })).toBeVisible();
  await expect(page.getByAltText("Two people at a table")).toBeVisible();
  await expect(
    page.locator("strong", { hasText: "pricing page" }),
  ).toBeVisible();
  // Then the break and the paywall: the server sent no paid words.
  await expect(page.getByText(paywallBreakLine)).toBeVisible();
  await expect(page.getByText(paidWords)).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Get the next issue by email" }),
  ).toBeVisible();
  await expect(page.locator("[data-field-hidden]")).toHaveCount(0);
  expect(await noSideScroll(page)).toBe(true);

  // No subtitle, cover, topics or authors: those are left out, and the
  // date stays.
  await page.goto(`/newsletter/${bare.slug}`);
  await expect(
    page.getByRole("heading", { level: 1, name: bare.title }),
  ).toBeVisible();
  await expect(page.getByText("Just words, nothing else.")).toBeVisible();
  await expect(page.getByText("2 Dec 2026")).toBeVisible();
  await expect(page.getByRole("list", { name: "Topics" })).toHaveCount(0);
  await expect(page.getByRole("img", { name: /./ })).toHaveCount(0);
  await expect(page.getByText(paywallBreakLine)).toHaveCount(0);
  await expect(page.locator("[data-field-hidden]")).toHaveCount(0);
  await expect(page.getByText(/\{(post|author)\./)).toHaveCount(0);
  expect(await noSideScroll(page)).toBe(true);
});

/* The editor ------------------------------------------------------------- */

const design = {
  id: "page_post",
  slug: newsletterPageSlugs.post,
  title: postPage.title,
  description: "",
  status: "published" as const,
  hasUnpublishedChanges: false,
  publishedAt: now,
  updatedAt: now,
  updatedBy: "user_e2e",
  content: templateContent(postPage) as PageContent,
  access: null,
  accessFolder: null,
};

async function admin(page: BrowserPage) {
  // Whatever the editor asks that this test doesn't answer finds nothing.
  await page.route("**/api/admin/**", (route) =>
    route.fulfill({ status: 404, json: { error: "Not found" } }),
  );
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
          onboardedAt: now,
          role: "admin",
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
  await page.route(/\/api\/admin\/pages\/[^/]+$/, (route) => {
    if (route.request().method() === "PATCH")
      Object.assign(design, route.request().postDataJSON());
    return route.fulfill({ json: design });
  });
  const asked: (string | null)[] = [];
  await page.route("**/api/admin/newsletter/page-preview*", (route) => {
    const slug = new URL(route.request().url()).searchParams.get("post");
    asked.push(slug);
    const shown = slug === bare.slug ? bare : pricing;
    const preview: PostPagePreview = {
      items: [
        {
          id: pricing.id,
          slug: pricing.slug,
          title: pricing.title,
          status: "published",
          cover: pricing.cover?.src ?? null,
        },
        {
          id: bare.id,
          slug: bare.slug,
          title: bare.title,
          status: "draft",
          cover: null,
        },
      ],
      shown: { post: shown, preview: shown === bare },
    };
    return route.fulfill({ json: preview });
  });
  return { asked };
}

test("an admin designs the Post page with any post's fields, drafts too, and finds the Post blocks in Insert", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "The editor's panels need a wide screen",
  );
  const { asked } = await admin(page);
  await page.goto(`/admin/pages/${design.id}/edit`);
  // The first spec to open the editor may wait for the dev server to
  // build it.
  await expect(page.getByRole("status")).toHaveText("Saved", {
    timeout: 15_000,
  });
  const canvas = page.locator(".page-editor-frame");

  // The newest published post fills the design in, sealed: the paywall
  // stands where the paid part would be.
  await expect(
    page.getByRole("button", { name: `Previewing: ${pricing.title}` }),
  ).toBeVisible();
  await expect(
    canvas.getByRole("heading", { level: 1, name: pricing.title }),
  ).toBeVisible();
  await expect(canvas.getByText(pricing.subtitle)).toBeVisible();
  await expect(canvas.getByText(paywallBreakLine)).toBeVisible();
  await expect(canvas.getByText(paidWords)).toHaveCount(0);
  const hidden = canvas.locator("[data-field-hidden]");
  await expect(hidden).toHaveCount(0);
  // Comments, under the signup, says where members' comments go.
  await expect(
    canvas.getByText("Members' comments on the post show here on the site."),
  ).toBeVisible();

  // Previewing the draft: its empty layers are faded with why, it's marked
  // as a preview, and the address keeps the choice.
  await page
    .getByRole("button", { name: `Previewing: ${pricing.title}` })
    .click();
  await page.getByRole("option", { name: /^A bare draft/ }).click();
  await expect(page).toHaveURL(/[?&]post=a-bare-draft/);
  await expect(
    canvas.getByRole("heading", { level: 1, name: bare.title }),
  ).toBeVisible();
  await expect(canvas.getByText("Preview: not published.")).toBeVisible();
  for (const why of [
    "Hidden on the site: this post has no topics.",
    "Hidden on the site: this post has no subtitle.",
  ])
    await expect(
      canvas.locator(`[data-field-hidden][title="${why}"]`),
    ).toHaveCount(1);
  expect(asked).toContain(bare.slug);

  // Insert field lists the post's fields with the draft's values.
  const layers = page.getByRole("navigation", { name: "Layers" });
  await layers.getByRole("button", { name: /^Title/ }).click();
  const panel = page.getByRole("complementary", { name: "Style" });
  const words = panel.getByRole("textbox", { name: "Text", exact: true });
  await words.click();
  await words.evaluate((field: HTMLTextAreaElement) =>
    field.setSelectionRange(field.value.length, field.value.length),
  );
  await panel.getByRole("button", { name: "Insert a field into text" }).click();
  const date = page.getByRole("option", { name: /^Date/ }).first();
  await expect(date).toContainText("2 Dec 2026");
  await date.click();
  await expect
    .poll(
      () =>
        Object.values(design.content).find(
          (node) => node.custom?.displayName === "Title",
        )?.props.text,
    )
    .toBe("{post.title} {post.date}");

  // Insert has the Post blocks in their own group.
  await page.getByRole("tab", { name: "Insert" }).click();
  for (const name of ["Authors", "Topics", "Post body"])
    await expect(
      page.getByRole("button", { name: new RegExp(`^${name}`) }).first(),
    ).toBeVisible();
});
