import { expect, type Page, test } from "@playwright/test";
import {
  type Annotation,
  type AnnotationCreate,
  type AnnotationStatus,
  annotationPath,
  annotationReview,
  type ComparePageSideData,
  type DesignManifest,
  type DesignRecord,
  defaultSiteStyles,
  type PageComponentName,
  type PageContent,
  type SiteComponent,
  variantTree,
} from "@repo/contracts";
import { expectControlsApart } from "./layout";
import { stubShell } from "./shell";

// Annotate (PRD 111): pinning a note on part of a component in the
// workshop, at a phone's width and on a desktop; the notes panel grouped by
// the part, with On screen; Fix all sending notes to the admin's agent;
// Ready to review opening a compare of the variant against Current; the
// inbox; and resolving. The API is a small in-memory stub: the notes, the
// design tasks they make, the agent tools and their refusals are tested
// against a database in apps/server/tests/integration/annotations.test.ts.
const now = "2026-12-03T10:00:00.000Z";
const errors = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const seen: string[] = [];
  errors.set(page, seen);
  page.on("pageerror", (error) => {
    // WebKit reports a fetch cut short, by a navigation or a frame going
    // away, as an access-control failure; it isn't one.
    if (!error.message.endsWith("due to access control checks."))
      seen.push(error.message);
  });
});
test.afterEach(async ({ page }) => {
  expect(errors.get(page) ?? []).toEqual([]);
});

const record = (id: string, file: string): DesignRecord => {
  const [kind, code] = id.split(/:(.*)/) as [DesignRecord["kind"], string];
  return {
    id,
    kind,
    name: code,
    code,
    group: "Kit",
    file,
    line: 1,
    props: [],
    moreProps: 0,
    renders: [],
    uses: 0,
  };
};
const manifest: DesignManifest = {
  version: 1,
  generatedAt: now,
  records: [
    record(
      "block:PricingPlans",
      "apps/web/src/features/site/blocks/pages/pricing.tsx",
    ),
    record("ui:Button", "packages/ui/src/components/button.tsx"),
    {
      ...record("route:/admin/users", "apps/web/src/routes/admin/users.tsx"),
      name: "/admin/users",
      path: "/admin/users",
    },
    // Acts when it's opened: never drawn in a frame, never pinned.
    {
      ...record("route:/checkout", "apps/web/src/routes/(public)/checkout.tsx"),
      name: "/checkout",
      path: "/checkout",
    },
  ],
};

type Node = PageContent[string];
const node = (
  resolvedName: PageComponentName,
  props: Record<string, unknown>,
  parent: string | null,
  nodes: string[] = [],
  name?: string,
): Node => ({
  type: { resolvedName },
  isCanvas: nodes.length > 0 || resolvedName === "Stack",
  props,
  displayName: resolvedName,
  custom: name ? { displayName: name } : {},
  hidden: false,
  nodes,
  linkedNodes: {},
  parent,
});
const statTree = {
  ROOT: node("Page", {}, null, ["main"]),
  main: node(
    "Stack",
    { style: { desktop: { padding: 24, gap: 8 } } },
    "ROOT",
    ["figure", "caption"],
    "Stat",
  ),
  figure: node(
    "Text",
    { text: "12", tag: "p", preset: "h2" },
    "main",
    [],
    "Value",
  ),
  caption: node(
    "Text",
    { text: "Teams on the plan", tag: "p" },
    "main",
    [],
    "Caption",
  ),
} as PageContent;
const statCard: SiteComponent = {
  id: "component_stat",
  name: "Stat card",
  tree: statTree,
  props: [],
  variants: [
    {
      id: "calm",
      name: "Calm",
      overrides: [{ layer: "figure", prop: "text", value: "48" }],
      draft: true,
      note: "Quieter type, so the number leads.",
    },
  ],
  updatedAt: now,
  updatedBy: "user_e2e",
  publishedAt: now,
  hasUnpublishedChanges: true,
};

const grace = { id: "user_e2e", name: "Grace", image: null };
const at = (minutes: number) =>
  new Date(Date.parse(now) + minutes * 60_000).toISOString();
const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** A note as the API answers it. */
function note(given: {
  n: number;
  component: string;
  componentName: string;
  element: { name: string; path: string };
  text: string;
  state?: string | null;
  width?: number;
  variant?: string | null;
  status?: AnnotationStatus;
  made?: string[];
}): Annotation {
  const status = given.status ?? "open";
  const task =
    status === "open" || status === "resolved"
      ? null
      : {
          id: `task_${given.n}`,
          status:
            status === "ready"
              ? ("done" as const)
              : status === "waiting"
                ? ("open" as const)
                : ("in_progress" as const),
          note: null,
        };
  const variant = given.variant ?? null;
  return {
    id: uuid(given.n),
    component: given.component,
    componentName: given.componentName,
    variant,
    pin: {
      state: given.state ?? null,
      width: given.width ?? 1280,
      theme: "light",
      element: given.element,
      x: 0.5,
      y: 0.5,
      frameX: 40,
      frameY: 40,
      view: "workshop",
    },
    comments: [
      {
        id: `comment_${given.n}`,
        author: grace,
        body: given.text,
        mentions: [],
        createdAt: at(given.n),
        editedAt: null,
      },
    ],
    status,
    task,
    review:
      status === "ready"
        ? annotationReview({
            component: given.component,
            variant,
            task: {
              status: "done",
              variants: given.made ?? [],
              files: [],
            },
          })
        : null,
    fixedAt: null,
    resolvedAt: null,
    resolvedBy: null,
    unread: false,
    createdAt: at(given.n),
    lastActivityAt: at(given.n),
  };
}

type Write = { method: string; url: string; body: unknown };

/**
 * Signed in as an admin, with the notes kept in memory: what's asked of
 * them changes them, and every write to the admin API is kept.
 */
async function signedIn(page: Page, seeded: Annotation[] = []) {
  const notes = [...seeded];
  const writes: Write[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url()).pathname;
    if (request.method() === "GET" || !url.startsWith("/api/admin/")) return;
    let body: unknown = null;
    try {
      body = request.postDataJSON();
    } catch {
      body = null;
    }
    writes.push({ method: request.method(), url, body });
  });

  await stubShell(page);
  // Anything else the admin asks for isn't there (a 401 would sign out);
  // routes added later are tried first.
  await page.route("**/api/admin/**", (route) =>
    route.fulfill({ status: 404, json: { error: "Not found" } }),
  );
  // Every frame runs the app and asks too: the routes cover them as well.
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
          role: "admin",
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({
      json: {
        users: 1,
        admins: 1,
        newUsers30d: 1,
        organisations: 0,
        activeSubscriptions: 0,
        pastDueSubscriptions: 0,
        affiliates: 0,
        pendingApplications: 0,
        pendingProposals: 0,
        pages: 0,
        publishedPages: 0,
      },
    }),
  );
  await page.route("**/api/admin/site/status", (route) =>
    route.fulfill({
      json: {
        mode: "live",
        launchAt: null,
        backBy: null,
        timeZone: "UTC",
        changedAt: null,
        changedBy: null,
        pages: { comingSoon: null, maintenance: null },
        open: [],
        rendering: true,
      },
    }),
  );
  await page.route("**/api/admin/site/styles", (route) =>
    route.fulfill({
      json: {
        draft: defaultSiteStyles,
        published: defaultSiteStyles,
        changed: false,
        publishedAt: null,
        updatedAt: null,
      },
    }),
  );
  await page.route("**/api/admin/design/manifest", (route) =>
    route.fulfill({ json: manifest }),
  );
  await page.route("**/api/admin/design/pages", (route) =>
    route.fulfill({ json: { pages: [] } }),
  );
  await page.route("**/api/admin/design/tasks**", (route) =>
    route.fulfill({ json: { tasks: [] } }),
  );
  await page.route("**/api/admin/page-comment-people", (route) =>
    route.fulfill({ json: { people: [grace] } }),
  );

  // Stat card, and each of its sides as compare reads them.
  await page.route("**/api/admin/components/component_stat**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/versions"))
      return route.fulfill({ json: { versions: [] } });
    return route.fulfill({ json: statCard });
  });
  await page.route(
    "**/api/admin/compare/components/component_stat/*",
    (route) => {
      const side = route.request().url().split("/").at(-1) ?? "";
      const variant =
        statCard.variants.find((each) => `c.${each.id}` === side) ?? null;
      if (side !== "main" && !variant)
        return route.fulfill({ status: 404, json: { error: "No" } });
      const data: ComparePageSideData = {
        kind: variant ? "variant" : "draft",
        page: {
          slug: "",
          title: variant ? `Stat card: ${variant.name}` : "Stat card",
          description: "",
          content: variantTree(statCard, variant) as PageContent,
          publishedAt: now,
          noindex: true,
        },
        header: null,
        footer: null,
        styles: defaultSiteStyles,
      };
      return route.fulfill({ json: data });
    },
  );

  // The notes.
  const counts = (list: Annotation[]) => ({
    open: list.filter((each) => !each.resolvedAt).length,
    resolved: list.filter((each) => each.resolvedAt).length,
  });
  await page.route("**/api/admin/design/annotations**", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const [, , , , , id, action] = url.pathname.split("/");
    if (request.method() === "GET") {
      const component = url.searchParams.get("component");
      const view = url.searchParams.get("view");
      const list = notes.filter(
        (each) =>
          (!component || each.component === component) &&
          (!view || each.pin.view === view),
      );
      return route.fulfill({
        json: { annotations: list, counts: counts(list) },
      });
    }
    if (id === "read") return route.fulfill({ status: 204 });
    if (id === "clear-resolved") {
      const { component } = request.postDataJSON() as { component?: string };
      const cleared = notes.filter(
        (each) =>
          each.resolvedAt && (!component || each.component === component),
      );
      for (const each of cleared) notes.splice(notes.indexOf(each), 1);
      return route.fulfill({ json: { cleared: cleared.length } });
    }
    if (id === "fix") {
      const { ids } = request.postDataJSON() as { ids: string[] };
      const sent = notes.filter(
        (each) => ids.includes(each.id) && each.status === "open",
      );
      for (const each of sent) {
        each.status = "waiting";
        each.task = { id: `task_${each.id}`, status: "open", note: null };
      }
      return route.fulfill({
        json: { annotations: sent, tasks: sent.length },
      });
    }
    if (!id) {
      const given = request.postDataJSON() as AnnotationCreate;
      const made: Annotation = {
        ...note({
          n: 100 + notes.length,
          component: given.component,
          componentName: given.component.split(":")[1] ?? "",
          element: given.pin.element,
          text: given.body,
        }),
        variant: given.variant ?? null,
        pin: given.pin,
        createdAt: new Date().toISOString(),
        lastActivityAt: new Date().toISOString(),
      };
      notes.push(made);
      return route.fulfill({ status: 201, json: made });
    }
    const found = notes.find((each) => each.id === id);
    if (!found) return route.fulfill({ status: 404, json: { error: "No" } });
    if (action === "resolve")
      Object.assign(found, {
        status: "resolved",
        resolvedAt: new Date().toISOString(),
        resolvedBy: grace,
      });
    return route.fulfill({ json: found });
  });
  await page.route("**/api/admin/design/inbox", (route) => {
    const ready = notes.filter((each) => each.status === "ready");
    return route.fulfill({
      json: {
        waiting: notes.filter((each) => each.status === "waiting").length,
        ready: ready.length,
        mentions: 0,
        items: ready.map((each) => ({
          kind: "ready",
          id: each.id,
          title: `${each.pin.element.name} in ${each.componentName}`,
          href: annotationPath(each),
          at: each.lastActivityAt,
        })),
      },
    });
  });
  return { notes, writes };
}

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

/** Where an element in a frame is on the page, through the frame's scale. */
async function spotIn(page: Page, title: string, find: string) {
  return page.evaluate(
    ([title, find]) => {
      const iframe = document.querySelector<HTMLIFrameElement>(
        `iframe[title="${title}"]`,
      );
      const doc = iframe?.contentDocument;
      const element = doc
        ? find.startsWith("text=")
          ? [...doc.querySelectorAll("p,span,a,h1,h2,h3,h4")].find(
              (each) => each.textContent?.trim() === find.slice(5),
            )
          : doc.querySelector(find)
        : null;
      if (!iframe || !element) throw new Error(`No ${find} in ${title}`);
      const outer = iframe.getBoundingClientRect();
      const scale = outer.width / iframe.offsetWidth;
      const inner = element.getBoundingClientRect();
      return {
        x: outer.left + (inner.left + inner.width / 2) * scale,
        y: outer.top + (inner.top + inner.height / 2) * scale,
      };
    },
    [title, find] as const,
  );
}

/** Annotate mode, on in the address and over the frames. */
async function annotating(page: Page) {
  await expect(page).toHaveURL(/annotate=true/);
  await expect(
    page.locator("[data-annotate-layer][data-annotating]").first(),
  ).toBeAttached();
}

/** Clicks, or on a phone taps, a point on the page. */
async function press(page: Page, point: { x: number; y: number }) {
  if (test.info().project.name === "mobile")
    await page.touchscreen.tap(point.x, point.y);
  else await page.mouse.click(point.x, point.y);
}

/** Scrolls the workshop's stage to its end, past the frame's top. */
const scrollStageToEnd = (page: Page) =>
  page.evaluate(() => {
    let element = document.querySelector("iframe")?.parentElement ?? null;
    while (element) {
      const { overflowY } = getComputedStyle(element);
      if (
        (overflowY === "auto" || overflowY === "scroll") &&
        element.scrollHeight > element.clientHeight
      ) {
        element.scrollTop = element.scrollHeight;
        return;
      }
      element = element.parentElement;
    }
    window.scrollTo(0, document.documentElement.scrollHeight);
  });

// Each frame boots the app.
test.describe.configure({ timeout: 120_000 });

test("a note pinned on the Pricing card's button at 390 px is listed under Button, says when it's on screen, and opens again at its width and state", async ({
  page,
}, testInfo) => {
  const stub = await signedIn(page);
  const phone = testInfo.project.name === "mobile";
  await page.goto("/admin/design/c/block:PricingPlans?state=default&width=390");
  const title = "PricingPlans, default at 390 px";
  const frame = page.locator(`iframe[title="${title}"]`);
  await expect(frame).toHaveAttribute("data-ready", "true", {
    timeout: 30_000,
  });
  const button = frame.contentFrame().locator(".pages-block-btn").first();
  await expect(button).toBeVisible();

  // Annotate, then a click (a tap on a phone) on the first plan's button.
  await page.getByRole("button", { name: "Annotate", exact: true }).click();
  await annotating(page);
  await button.scrollIntoViewIfNeeded();
  await press(page, await spotIn(page, title, ".pages-block-btn"));

  // The pin snapped to the button, and named it; the note is typed beside
  // it, or on a phone in a sheet across the bottom, in a thumb's reach.
  const draft = page.getByRole("dialog", { name: "New note on Button" });
  await expect(draft).toBeVisible();
  await expect(draft).toContainText("default · 390 px");
  if (phone) {
    const box = await draft
      .getByRole("button", { name: "Pin note" })
      .boundingBox();
    const height = page.viewportSize()?.height ?? 0;
    expect(box?.y ?? 0).toBeGreaterThan(height / 2);
    expect(await overflow(page)).toBeLessThanOrEqual(0);
  }
  await draft
    .getByRole("combobox", { name: "Note" })
    .fill("Make the button full width on phones");
  await draft.getByRole("combobox", { name: "Note" }).press("Enter");
  await expect(draft).toHaveCount(0);

  // What was saved: the component, the state, width and theme, and the
  // part it snapped to.
  const created = stub.writes.filter(
    (write) => write.url === "/api/admin/design/annotations",
  );
  expect(created).toHaveLength(1);
  expect(created[0]?.body).toMatchObject({
    component: "block:PricingPlans",
    variant: null,
    pin: {
      state: "default",
      width: 390,
      theme: "light",
      element: { name: "Button", path: expect.stringMatching(/^[\d.]+$/) },
      view: "workshop",
    },
    body: "Make the button full width on phones",
  });

  // It opens in the panel, under Button, on screen; its pin is numbered
  // and a thumb's width.
  const group = page.getByRole("region", { name: "Button: 1 note" });
  await expect(group).toBeVisible();
  await expect(
    group.getByText("Make the button full width on phones"),
  ).toBeVisible();
  const pin = page.getByRole("button", { name: "Note 1 on Button" });
  await expect(pin).toBeVisible();
  const pinBox = await pin.boundingBox();
  expect(pinBox?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(pinBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  await expect(group.getByText("On screen")).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: testInfo.outputPath("annotate-pinned.png") });

  // Scrolled out of view, it isn't on screen; back in view, it is.
  await scrollStageToEnd(page);
  await expect(group.getByText("On screen")).toHaveCount(0);
  await pin.scrollIntoViewIfNeeded();
  await expect(group.getByText("On screen")).toBeVisible();

  // Elsewhere, at another width with every state drawn, opening the note
  // from the panel brings back the width and state it was pinned at.
  const id = stub.notes[0]?.id ?? "";
  await page.goto("/admin/design/c/block:PricingPlans?width=1280&panel=notes");
  await page.getByRole("button", { name: "Open note 1" }).click();
  await expect(page).toHaveURL(/width=390/);
  await expect(page).toHaveURL(/state=default/);
  await expect(page).toHaveURL(new RegExp(`note=${id}`));
  await expect(frame).toHaveAttribute("data-ready", "true", {
    timeout: 30_000,
  });
  await expect(pin).toBeVisible();

  // So does a link to it.
  await page.goto(`/admin/design/c/block:PricingPlans?note=${id}`);
  await expect(page).toHaveURL(/width=390/);
  await expect(page).toHaveURL(/state=default/);
  await expect(page).toHaveURL(/panel=notes/);
  await expect(
    page.getByRole("region", { name: "Button: 1 note" }),
  ).toBeVisible();
  await expect(pin).toBeVisible({ timeout: 30_000 });
  await expect(pin).toHaveAttribute("aria-pressed", "true");
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("three notes picked and sent with Fix all wait for the agent, the inbox counts them, and resolving one counts it resolved", async ({
  page,
}, testInfo) => {
  const pricing = {
    component: "block:PricingPlans",
    componentName: "PricingPlans",
    state: "default",
    width: 390,
  };
  const stub = await signedIn(page, [
    note({
      ...pricing,
      n: 1,
      element: { name: "Button", path: "0.0.0.1.0" },
      text: "Full width on phones",
    }),
    note({
      ...pricing,
      n: 2,
      element: { name: "Price card", path: "0.0.0" },
      text: "Less padding",
    }),
    note({
      ...pricing,
      n: 3,
      element: { name: "Heading", path: "0.0.0.0.0" },
      text: "Bigger plan names",
    }),
  ]);
  await page.goto(
    "/admin/design/c/block:PricingPlans?state=default&width=390&panel=notes",
  );
  const resolved = page.getByTestId("resolved-count");
  await expect(resolved).toHaveText("0");
  await expect(page.locator("li[data-note]")).toHaveCount(3);
  await expect(
    page.getByRole("button", {
      name: "Inbox: 0 waiting for an agent, 0 ready to review, 0 mentions",
    }),
  ).toBeVisible();

  for (const n of [1, 2, 3])
    await page.getByRole("checkbox", { name: `Select note ${n}` }).click();
  const fixAll = page.getByRole("button", { name: /^Fix all with agent/ });
  await expect(fixAll).toContainText("· 3");
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await fixAll.click();
  await expect(page.getByText("Sent 3 notes to your agent")).toBeVisible();

  // One request, with the three notes; each makes a design task.
  expect(
    stub.writes
      .filter((write) => write.url.endsWith("/fix"))
      .map((write) => write.body),
  ).toEqual([{ ids: [uuid(1), uuid(2), uuid(3)] }]);
  for (const item of await page.locator("li[data-note]").all())
    await expect(item).toContainText("Waiting for agent");
  await expect(
    page.getByRole("button", {
      name: "Inbox: 3 waiting for an agent, 0 ready to review, 0 mentions",
    }),
  ).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("annotate-fixed.png") });

  // A person resolves one: it's counted resolved and leaves the list.
  await page.getByRole("button", { name: "Resolve note 1" }).click();
  await expect(resolved).toHaveText("1");
  await expect(page.locator("li[data-note]")).toHaveCount(2);
  expect(
    stub.writes
      .filter((write) => write.url.endsWith("/resolve"))
      .map((write) => write.url),
  ).toEqual([`/api/admin/design/annotations/${uuid(1)}/resolve`]);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("a note the agent made a variant for is ready to review: the inbox lists it, and its link compares the variant with Current", async ({
  page,
}, testInfo) => {
  const phone = testInfo.project.name === "mobile";
  const ready = note({
    n: 1,
    component: "component:component_stat",
    componentName: "Stat card",
    element: { name: "Value", path: "0.0" },
    text: "The number should lead",
    status: "ready",
    made: ["calm"],
  });
  const stub = await signedIn(page, [ready]);

  // The admin header counts it.
  await page.goto("/admin");
  const inbox = page.getByRole("button", {
    name: "Inbox: 0 waiting for an agent, 1 ready to review, 0 mentions",
  });
  await expect(inbox).toBeVisible();
  // Beside the site's name, not over it, on a phone too.
  await expectControlsApart(page.locator("header[data-slot=top-bar]"));
  await expect(
    page.getByRole("banner").getByRole("link", { name: "Open app" }),
  ).toBeVisible();
  await inbox.click();
  const item = page.getByRole("link", { name: /Value in Stat card/ });
  await expect(item).toContainText("Ready to review");
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  // It opens the note where it was pinned.
  await item.click();
  await expect(page).toHaveURL(
    new RegExp(
      `/admin/design/c/component(%3A|:)component_stat\\?.*note=${ready.id}`,
    ),
  );
  await expect(page).toHaveURL(/panel=notes/);

  // The note says so, and links to the variant against Current.
  const review = page.getByRole("link", { name: "Ready to review" });
  await expect(review).toHaveAttribute(
    "href",
    "/admin/design/compare?component=component%3Acomponent_stat&variant=calm",
  );
  await review.click();
  await expect(page).toHaveURL(/\/admin\/design\/compare\?/);
  await expect(page).toHaveURL(/variant=calm/);
  await expect(
    page
      .frameLocator('iframe[title="After: Calm"]')
      .getByText("48", { exact: true }),
  ).toBeVisible({ timeout: 30_000 });
  if (!phone)
    await expect(
      page
        .frameLocator('iframe[title="Before: Current"]')
        .getByText("12", { exact: true }),
    ).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("combobox", { name: "After" })).toHaveText(
    "Calm",
  );
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: testInfo.outputPath("annotate-review.png") });
  if (phone) return;

  // A note pinned here, on the variant, is the variant's.
  await page.getByRole("button", { name: "Annotate", exact: true }).click();
  await annotating(page);
  await press(page, await spotIn(page, "After: Calm", "text=48"));
  const draft = page.getByRole("dialog", { name: /^New note on / });
  await expect(draft).toBeVisible();
  await draft.getByRole("combobox", { name: "Note" }).fill("Tighter still");
  await draft.getByRole("combobox", { name: "Note" }).press("Enter");
  await expect(draft).toHaveCount(0);
  const created = stub.writes.find(
    (write) => write.url === "/api/admin/design/annotations",
  )?.body as AnnotationCreate | undefined;
  expect(created).toMatchObject({
    component: "component:component_stat",
    variant: "calm",
    pin: { state: null, view: "compare" },
    body: "Tighter still",
  });
  await expect(
    page.getByRole("region", {
      name: `${created?.pin.element.name}: 1 note`,
    }),
  ).toBeVisible();
});

/* Part B: app routes, the Map, Clear resolved ----------------------------- */

const usersRoute = "route:/admin/users";

test("an app route's screen lists its notes, takes a pin in development, and clears its resolved notes; its notes don't go to the agent", async ({
  page,
}, testInfo) => {
  const phone = testInfo.project.name === "mobile";
  const open = {
    ...note({
      n: 1,
      component: usersRoute,
      componentName: "/admin/users",
      element: { name: "Table", path: "0.1" },
      text: "Too many columns on a phone",
    }),
  };
  // Low on the screen, away from its heading.
  open.pin = {
    ...open.pin,
    view: "page",
    element: { name: "Table", path: "" },
    y: 0.95,
  };
  const done = {
    ...note({
      n: 2,
      component: usersRoute,
      componentName: "/admin/users",
      element: { name: "Heading", path: "0.0" },
      text: "Shorter title",
      status: "resolved",
    }),
    resolvedAt: at(3),
    resolvedBy: grace,
  };
  done.pin = { ...done.pin, view: "page" };
  const stub = await signedIn(page, [open, done]);
  await page.goto(
    `/admin/design/c/${encodeURIComponent(usersRoute)}?panel=notes`,
  );
  await expect(
    page.getByRole("heading", { level: 1, name: "/admin/users" }),
  ).toBeVisible();
  await expect(page.getByText("Too many columns on a phone")).toBeVisible();
  // A route's notes stay with the people: no Fix all.
  await expect(page.getByRole("button", { name: /Fix all/ })).toHaveCount(0);

  // Clear resolved archives the resolved one; the open one stays.
  await page.getByRole("button", { name: "Clear resolved" }).click();
  await expect(
    page.getByRole("button", { name: "Clear resolved" }),
  ).toHaveCount(0);
  expect(
    stub.writes.find((write) => write.url.endsWith("/clear-resolved"))?.body,
  ).toEqual({ component: usersRoute });
  await expect(page.getByText("Too many columns on a phone")).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  // In development, a pin on the screen itself, at its width.
  const title = "/admin/users at 1280 px";
  const frame = page.locator(`iframe[title="${title}"]`);
  await expect(frame.contentFrame().locator("main h1").first()).toBeVisible({
    timeout: 30_000,
  });
  await page.getByRole("button", { name: "Annotate", exact: true }).click();
  await annotating(page);
  await press(page, await spotIn(page, title, "main h1"));
  const draft = page.getByRole("dialog", { name: /^New note on / });
  await expect(draft).toBeVisible();
  await expect(draft).toContainText("1280 px");
  await draft.getByRole("combobox", { name: "Note" }).fill("Say who's here");
  await draft.getByRole("combobox", { name: "Note" }).press("Enter");
  await expect(draft).toHaveCount(0);
  const created = stub.writes.filter(
    (write) => write.url === "/api/admin/design/annotations",
  );
  expect(created).toHaveLength(1);
  expect(created[0]?.body).toMatchObject({
    component: usersRoute,
    pin: { width: 1280, view: "page" },
    body: "Say who's here",
  });
  if (phone) await expect(page).toHaveURL(/panel=notes/);
  await expect(page.getByText("Say who's here").first()).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("annotate-screen.png") });

  // A route that acts when it's opened isn't drawn, and takes no pins.
  await page.goto(`/admin/design/c/${encodeURIComponent("route:/checkout")}`);
  await expect(page.getByText(/acts when it's opened/)).toBeVisible();
  await expect(page.locator("iframe")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Annotate", exact: true }),
  ).toHaveCount(0);
});

test("a note pinned on the Map's Button card sits on the card, and a link to it opens the Map at its node; a pin opens the component's notes", async ({
  page,
}, testInfo) => {
  const seeded = note({
    n: 1,
    component: "ui:Button",
    componentName: "Button",
    element: { name: "Button", path: "" },
    text: "Check the focus ring",
  });
  seeded.pin = { ...seeded.pin, view: "map" };
  // A note pinned in the workshop isn't drawn on the Map.
  const inWorkshop = note({
    n: 2,
    component: "ui:Button",
    componentName: "Button",
    element: { name: "Button", path: "0" },
    text: "Rounder corners",
  });
  const stub = await signedIn(page, [seeded, inWorkshop]);
  await page.goto(`/admin/design?view=map&node=ui:Button&note=${seeded.id}`);
  const pin = page.locator(`[data-note-pin="${seeded.id}"]`);
  await expect(pin).toBeVisible({ timeout: 30_000 });
  await expect(pin).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(`[data-note-pin="${inWorkshop.id}"]`)).toHaveCount(
    0,
  );

  // Annotate: a click on the card, away from the pin, starts a note.
  await page.getByRole("button", { name: "Annotate", exact: true }).click();
  await expect(page).toHaveURL(/annotate=true/);
  await expect(
    page.getByText("Click a component or a screen to pin a note"),
  ).toBeVisible();
  // A site page has no spot; the route and the components do.
  await expect(page.locator("[data-map-pin-spot]")).toHaveCount(3);
  await page
    .locator('[data-map-pin-spot="ui:Button"]')
    .click({ position: { x: 24, y: 24 } });
  const draft = page.getByRole("dialog", { name: "New note on Button" });
  await expect(draft).toBeVisible();
  await expect(draft).toContainText("on the Map");
  await draft.getByRole("combobox", { name: "Note" }).fill("Too many sizes");
  await draft.getByRole("combobox", { name: "Note" }).press("Enter");
  await expect(draft).toHaveCount(0);
  const created = stub.writes.filter(
    (write) => write.url === "/api/admin/design/annotations",
  );
  expect(created).toHaveLength(1);
  expect(created[0]?.body).toMatchObject({
    component: "ui:Button",
    pin: { state: null, element: { name: "Button", path: "" }, view: "map" },
    body: "Too many sizes",
  });
  const made = stub.notes.at(-1)?.id ?? "";
  await expect(page).toHaveURL(new RegExp(`note=${made}`));
  await expect(page.locator(`[data-note-pin="${made}"]`)).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: testInfo.outputPath("annotate-map.png") });

  // Escape leaves annotate mode; a pin opens the note in the Button's view,
  // without changing its width.
  await page.keyboard.press("Escape");
  await expect(page).not.toHaveURL(/annotate=true/);
  await pin.click();
  await expect(page).toHaveURL(/\/admin\/design\/c\/ui(:|%3A)Button/);
  await expect(page).toHaveURL(/panel=notes/);
  await expect(page).not.toHaveURL(/width=/);
  await expect(page.getByText("Check the focus ring")).toBeVisible();
});
