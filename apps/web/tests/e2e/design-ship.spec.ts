import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  type ComparePageSideData,
  type DesignTask,
  defaultSiteStyles,
  type PageContent,
  type ReviewBoard,
  type ReviewBoardSummary,
  type ReviewShot,
  type ShipChange,
  type ShipChangeSet,
  type ShipCodeChange,
  type ShipSettings,
  starterPageContent,
} from "@repo/contracts";
import { expectControlsApart } from "./layout";
import { stubShell } from "./shell";

// Ship (PRD 112): the Ship button in Admin → Design, a review board with
// each change's before and after, its screenshots, approving a version, a
// draft that moves after, and publishing; asking your agent for a pull
// request and the link it reports; a site that publishes only approved
// reviews; and the demo viewer, who reads a board but can't act on it. The
// API is stubbed and keeps the boards in memory; who may do what, the
// approval rule and the publish itself are tested against a database in
// apps/server/tests/integration/ship.test.ts and ship-pull-requests.test.ts.
const now = "2026-12-03T10:00:00.000Z";
const later = "2026-12-03T10:05:00.000Z";
const grace = { id: "user_e2e", name: "Grace Hopper" };
const boardId = "b0".repeat(16);
const errors = new WeakMap<BrowserPage, string[]>();
// A screenshot as the stub serves it back: one white pixel.
const pixel = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

const pricing: ShipChange = {
  ref: "page:page_pricing",
  kind: "page",
  id: "page_pricing",
  label: "Pricing",
  detail: "/pricing",
  live: true,
  scheduledAt: null,
  updatedAt: now,
};
const launch: ShipChange = {
  ref: "page:page_launch",
  kind: "page",
  id: "page_launch",
  label: "Launch",
  detail: "/launch",
  live: false,
  scheduledAt: null,
  updatedAt: now,
};

/** A design task's files on the agent's branch: a code change. */
const compact: ShipCodeChange = {
  taskId: "c1".repeat(16),
  target: "ui:Button",
  targetName: "Button",
  preset: "polish",
  status: "done",
  files: [
    {
      path: "packages/ui/src/components/button.variants/compact.tsx",
      name: "Compact",
      note: "Tighter padding",
    },
  ],
  updatedAt: now,
};
const prUrl = "https://github.com/acme/site/pull/42";

function pageContent(heading: string): PageContent {
  const content = structuredClone(starterPageContent(heading));
  (content.ROOT as { props: object }).props = {
    background: "#ffffff",
    color: "#111111",
    nav: "light",
  };
  return content;
}
const side = (
  kind: ComparePageSideData["kind"],
  slug: string,
  heading: string,
): ComparePageSideData => ({
  kind,
  page: {
    slug,
    title: heading,
    description: "",
    content: pageContent(heading),
    publishedAt: now,
    noindex: true,
  },
  header: null,
  footer: null,
  styles: defaultSiteStyles,
});
const sides: Record<string, ComparePageSideData> = {
  "page_pricing/live": side("live", "pricing", "Plans for teams"),
  "page_pricing/draft": side("draft", "pricing", "Simple pricing"),
  "page_launch/draft": side("draft", "launch", "Launch week"),
};

/** A change's screenshots, every side it has at every width. */
function shotsOf(index: number, change: ShipChange): ReviewShot[] {
  return (
    change.live ? (["before", "after"] as const) : (["after"] as const)
  ).flatMap((which) =>
    ([1280, 768, 390] as const).map((width) => ({
      side: which,
      width,
      url: `/api/admin/design/boards/${boardId}/shots/${index}-${which}-${width}.webp?v=1`,
      imageWidth: width,
      imageHeight: 900,
    })),
  );
}

/** A board on version 1 of both changes, its screenshots taken or not. */
function boardOf(shots: boolean, extra: Partial<ReviewBoard> = {}) {
  return {
    id: boardId,
    title: "Launch week",
    brief: "A new launch page and a shorter pricing heading.",
    review: true,
    version: 1,
    state: "in_review",
    changes: [pricing, launch].map((change, index) => ({
      ...change,
      status: "same" as const,
      shots: shots ? shotsOf(index, change) : [],
    })),
    code: [],
    notes: [],
    decisions: [],
    published: null,
    pullRequest: null,
    createdBy: grace,
    createdAt: now,
    updatedAt: now,
    ...extra,
  } satisfies ReviewBoard;
}

function summaryOf(board: ReviewBoard): ReviewBoardSummary {
  return {
    id: board.id,
    title: board.title,
    review: board.review,
    version: board.version,
    state: board.state,
    createdBy: board.createdBy,
    createdAt: board.createdAt,
    updatedAt: board.updatedAt,
    changes: board.changes.map(({ ref, kind, id, label, live }) => ({
      ref,
      kind,
      id,
      label,
      live,
    })),
    covers: board.changes.flatMap((change) =>
      change.shots
        .filter((shot) => shot.side === "after" && shot.width === 1280)
        .map((shot) => shot.url),
    ),
    publishedAt: board.published?.at ?? null,
  };
}

type Write = { method: string; url: string; body: unknown };

/** The screenshots one upload sends: what each file is, and how many. */
function readShots(body: Buffer | null) {
  const text = body?.toString("latin1") ?? "";
  const json = text.match(/name="shots"\r\n\r\n([\s\S]*?)\r\n--/)?.[1];
  return {
    meta: json
      ? (JSON.parse(json) as { side: "before" | "after"; width: number }[])
      : [],
    files: (text.match(/name="shot"; filename=/g) ?? []).length,
  };
}

/**
 * Signed in (an admin, or the demo viewer), with what's changed and the
 * boards kept in memory. Every write to the admin API is kept to look at.
 */
async function signedIn(
  page: BrowserPage,
  {
    role = "admin",
    board = null,
    code = [],
    requireApproval = false,
  }: {
    role?: "admin" | "viewer";
    board?: ReviewBoard | null;
    code?: ShipCodeChange[];
    requireApproval?: boolean;
  } = {},
) {
  const writes: Write[] = [];
  const uploads: ReturnType<typeof readShots>[] = [];
  const state = {
    board,
    changes: [pricing, launch],
    code,
    settings: { requireApproval } as ShipSettings,
    tasks: [] as DesignTask[],
  };
  page.on("request", (request) => {
    const url = new URL(request.url()).pathname;
    if (request.method() === "GET" || !url.startsWith("/api/admin/")) return;
    let body: unknown = null;
    try {
      body = request.postDataJSON();
    } catch {
      body = "multipart";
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
          userId: grace.id,
          activeOrganizationId: null,
          expiresAt: "2027-01-01T00:00:00.000Z",
          createdAt: now,
          updatedAt: now,
        },
        user: {
          id: grace.id,
          name: grace.name,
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
        publishedAt: now,
        updatedAt: now,
      },
    }),
  );
  await page.route("**/api/admin/design/inbox", (route) =>
    route.fulfill({ json: { waiting: 0, ready: 0, mentions: 0, items: [] } }),
  );
  await page.route("**/api/admin/compare/pages/*/*", (route) => {
    const key = new URL(route.request().url()).pathname
      .split("/")
      .slice(-2)
      .join("/");
    const found = sides[key];
    return found
      ? route.fulfill({ json: found })
      : route.fulfill({ status: 404, json: { error: { message: "Gone" } } });
  });

  // What's changed since the last ship.
  await page.route("**/api/admin/design/ship/changes", (route) =>
    route.fulfill({
      json: {
        content: state.changes,
        code: state.code,
        notes: [],
        since: null,
      } satisfies ShipChangeSet,
    }),
  );
  // Ship's setting, and asking the agent for a pull request (part B).
  await page.route("**/api/admin/design/ship/settings", (route) => {
    if (route.request().method() === "PUT")
      state.settings = route.request().postDataJSON() as ShipSettings;
    return route.fulfill({ json: state.settings });
  });
  await page.route("**/api/admin/design/ship/pull-request", (route) => {
    const asked = route.request().postDataJSON() as {
      board?: string;
      note: string;
    };
    const task: DesignTask = {
      id: `${state.tasks.length + 1}`.padStart(32, "a"),
      target: null,
      targetName: asked.board ? (state.board?.title ?? "") : "Code changes",
      preset: "ship",
      count: 1,
      text: asked.note,
      view: { widths: [], state: null, states: [], theme: "light" },
      status: "open",
      note: null,
      image: null,
      screenshots: [],
      variants: [],
      files: [],
      discarded: [],
      applyFrom: null,
      board: asked.board ?? null,
      prUrl: null,
      createdBy: grace,
      createdAt: now,
      updatedAt: now,
    };
    state.tasks.push(task);
    if (asked.board && state.board)
      state.board = {
        ...state.board,
        pullRequest: {
          taskId: task.id,
          status: "open",
          url: null,
          note: "",
          updatedAt: now,
        },
      };
    return route.fulfill({ json: { task, created: true } });
  });
  // A board asks again for its pull request's task while the agent has it.
  await page.route("**/api/admin/design/tasks/*", (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1);
    const task = state.tasks.find((each) => each.id === id);
    return task
      ? route.fulfill({ json: task })
      : route.fulfill({ status: 404, json: { error: "Not found" } });
  });
  // The boards, and one board.
  await page.route("**/api/admin/design/boards", (route) => {
    const request = route.request();
    if (request.method() === "POST") {
      const asked = request.postDataJSON() as {
        title: string;
        brief: string;
        changes: string[];
      };
      const created = boardOf(false, {
        title: asked.title,
        brief: asked.brief,
      });
      created.changes = created.changes.filter((change) =>
        asked.changes.includes(change.ref),
      );
      state.board = created;
      return route.fulfill({ status: 201, json: created });
    }
    return route.fulfill({
      json: { boards: state.board ? [summaryOf(state.board)] : [] },
    });
  });
  await page.route(`**/api/admin/design/boards/${boardId}`, (route) => {
    if (!state.board)
      return route.fulfill({ status: 404, json: { error: "Not found" } });
    if (route.request().method() === "PATCH") {
      // The drafts as they are now: a new version, its screenshots kept.
      state.board = {
        ...state.board,
        version: state.board.version + 1,
        state: state.board.decisions.some(
          (each) => each.decision === "approved",
        )
          ? "changed"
          : "in_review",
        changes: state.board.changes.map((change) => ({
          ...change,
          status: "same",
        })),
      };
    }
    return route.fulfill({ json: state.board });
  });
  await page.route(
    `**/api/admin/design/boards/${boardId}/changes/*/shots*`,
    (route) => {
      const request = route.request();
      const index = Number(new URL(request.url()).pathname.split("/").at(-2));
      const sent = readShots(request.postDataBuffer());
      uploads.push(sent);
      const board = state.board;
      const change = board?.changes[index];
      if (!board || !change)
        return route.fulfill({ status: 404, json: { error: "Not found" } });
      change.shots = sent.meta.map(({ side: which, width }) => ({
        side: which,
        width: width as 390 | 768 | 1280,
        url: `/api/admin/design/boards/${boardId}/shots/${index}-${which}-${width}.webp?v=2`,
        imageWidth: width,
        imageHeight: 900,
      }));
      return route.fulfill({ json: board });
    },
  );
  await page.route(`**/api/admin/design/boards/${boardId}/shots/*`, (route) =>
    route.fulfill({ contentType: "image/png", body: pixel }),
  );
  const decide =
    (decision: "approved" | "changes_requested") =>
    (route: Parameters<Parameters<BrowserPage["route"]>[1]>[0]) => {
      const board = state.board;
      if (!board)
        return route.fulfill({ status: 404, json: { error: "Not found" } });
      const asked = route.request().postDataJSON() as {
        version: number;
        comment: string;
      };
      board.decisions = [
        {
          id: `decision_${board.decisions.length + 1}`,
          version: asked.version,
          decision,
          comment: asked.comment,
          by: grace,
          createdAt: now,
        },
        ...board.decisions,
      ];
      board.state = decision;
      return route.fulfill({ json: board });
    };
  await page.route(
    `**/api/admin/design/boards/${boardId}/approve`,
    decide("approved"),
  );
  await page.route(
    `**/api/admin/design/boards/${boardId}/request-changes`,
    decide("changes_requested"),
  );
  await page.route("**/api/admin/design/ship/publish", (route) => {
    const asked = route.request().postDataJSON() as
      | { board: string; version: number }
      | { changes: string[]; title?: string };
    const base =
      "board" in asked && state.board
        ? state.board
        : boardOf(true, {
            review: false,
            title: "title" in asked && asked.title ? asked.title : "Published",
          });
    const refs =
      "changes" in asked
        ? asked.changes
        : base.changes.map((change) => change.ref);
    // As the server reads it back: what went live shows as published.
    const published: ReviewBoard = {
      ...base,
      state: "published",
      changes: base.changes.map((change) =>
        refs.includes(change.ref)
          ? { ...change, status: "published" as const }
          : change,
      ),
      published: { done: refs, failed: [], at: now, by: grace },
    };
    state.board = published;
    state.changes = [];
    return route.fulfill({ json: { board: published, skipped: [] } });
  });
  return { writes, uploads, state };
}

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

const shipButton = (page: BrowserPage) =>
  page.getByRole("button", { name: /^Ship/ });
const figure = (page: BrowserPage, label: string, which: "before" | "after") =>
  page
    .getByRole("region", { name: label, exact: true })
    .locator(`figure[data-side="${which}"]`);
const overflow = (page: BrowserPage) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test("an admin sends what's changed for review, and the board takes its screenshots", async ({
  page,
}) => {
  test.slow();
  const { writes, uploads } = await signedIn(page);
  await page.goto("/admin/design?view=reviews");
  await expect(page.getByText("No review boards yet")).toBeVisible();

  // One button, top right, with how much has changed. With no code
  // changes there's nothing for a pull request.
  await expect(shipButton(page)).toHaveAttribute("data-ship-count", "2");
  await shipButton(page).click();
  await expect(
    page.getByRole("menuitem", { name: /Open a pull request/ }),
  ).toHaveAttribute("data-disabled", "");
  await expect(
    page.getByRole("menuitem", { name: /Open a pull request/ }),
  ).toContainText("No code changes since the last ship");
  await page.getByRole("menuitem", { name: "Submit for review…" }).click();

  // Everything's picked to begin with; the new page says it's new, and
  // each change shows drawn live, before and after.
  const dialog = page.getByRole("dialog", { name: "Submit for review" });
  await expect(
    dialog.getByRole("checkbox", { name: "Include Pricing" }),
  ).toBeChecked();
  await expect(
    dialog.getByRole("checkbox", { name: "Include Launch" }),
  ).toBeChecked();
  await expect(
    dialog.locator('[data-ship-change="page:page_launch"]'),
  ).toContainText("New");
  const preview = dialog.getByRole("region", {
    name: "Pricing, before and after",
  });
  await expect(
    preview.locator('figure[data-side="before"] iframe'),
  ).toHaveAttribute("src", /page=page_pricing&side=live&still=true/);
  await expect(
    preview.locator('figure[data-side="after"] iframe'),
  ).toHaveAttribute("src", /page=page_pricing&side=draft&still=true/);
  await dialog.getByRole("button", { name: /^Launch/ }).click();
  await expect(
    dialog
      .getByRole("region", { name: "Launch, before and after" })
      .locator('figure[data-side="before"]'),
  ).toContainText("Nothing of it is live yet");

  await dialog.getByLabel("Title").fill("Launch week");
  await dialog
    .getByLabel("Brief")
    .fill("A new launch page and a shorter pricing heading.");
  await dialog.getByRole("button", { name: "Submit 2 changes" }).click();
  await expect(page).toHaveURL(
    new RegExp(`/admin/design/boards/${boardId}\\?shoot=true$`),
  );
  expect(
    writes.find((write) => write.url === "/api/admin/design/boards"),
  ).toMatchObject({
    method: "POST",
    body: {
      title: "Launch week",
      brief: "A new launch page and a shorter pricing heading.",
      changes: ["page:page_pricing", "page:page_launch"],
    },
  });

  // The board takes its screenshots as it opens, in a box in the corner,
  // and the address stops asking once they're done.
  await expect(
    page.getByRole("heading", { name: "Launch week" }),
  ).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/admin/design/boards/${boardId}$`), {
    timeout: 75_000,
  });
  // Pricing has a live side and a draft; Launch only a draft. Each is
  // kept at three widths, and drawn from its screenshot.
  expect(uploads.map((upload) => upload.files)).toEqual([6, 3]);
  expect(uploads[0]?.meta).toContainEqual({ side: "before", width: 390 });
  await expect(figure(page, "Pricing", "before")).toHaveAttribute(
    "data-drawn",
    "screenshot",
  );
  await expect(figure(page, "Launch", "after")).toHaveAttribute(
    "data-drawn",
    "screenshot",
  );
  await expect(figure(page, "Launch", "before")).toHaveAttribute(
    "data-drawn",
    "none",
  );
  // Each side opens where the change is compared or edited.
  await expect(
    figure(page, "Pricing", "after").getByRole("link"),
  ).toHaveAttribute(
    "href",
    "/admin/design/compare?page=page_pricing&before=live&after=draft",
  );
  await expect(
    figure(page, "Launch", "after").getByRole("link"),
  ).toHaveAttribute("href", "/admin/pages/page_launch/edit");

  // The boards list shows it.
  await page.getByRole("link", { name: "Back to reviews" }).click();
  const card = page.locator(`[data-board="${boardId}"]`);
  await expect(card).toContainText("Launch week");
  await expect(card).toContainText("In review");
  await expect(card).toContainText("Pricing, Launch");
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("an approval covers its version only: a draft that moves after needs approving again", async ({
  page,
  isMobile,
}) => {
  const { writes, state } = await signedIn(page, { board: boardOf(true) });
  await page.goto(`/admin/design/boards/${boardId}`);
  await expect(page.locator("[data-board-state]")).toHaveText("In review");
  await expect(
    figure(page, "Pricing", "before").locator("img"),
  ).toHaveAttribute("alt", "Pricing, live, 1280 wide");
  // The width and the slider are in the address.
  await page.getByRole("radio", { name: "390" }).click();
  await expect(page).toHaveURL(/width=390/);
  await expect(figure(page, "Pricing", "after").locator("img")).toHaveAttribute(
    "alt",
    "Pricing, draft, 390 wide",
  );
  await page.getByRole("radio", { name: "Slider" }).click();
  await expect(page).toHaveURL(/mode=slider/);
  await expect(
    page.getByRole("slider", { name: "Wipe between live and draft" }),
  ).toBeVisible();
  if (isMobile) {
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    await expectControlsApart(
      page.locator('[data-change="page:page_pricing"]'),
    );
  }

  // Approve version 1.
  await page.getByRole("button", { name: "Approve" }).click();
  const approve = page.getByRole("dialog", { name: "Approve version 1" });
  await approve.getByRole("button", { name: "Approve" }).click();
  await expect(approve).toBeHidden();
  await expect(page.locator("[data-board-state]")).toHaveText("Approved");
  await expect(page.getByRole("button", { name: "Approve" })).toBeHidden();
  expect(writes.at(-1)).toMatchObject({
    url: `/api/admin/design/boards/${boardId}/approve`,
    body: { version: 1, comment: "" },
  });

  // Pricing's draft moves: the board says so, and can't be approved as
  // it stands.
  if (!state.board) throw new Error("No board");
  state.board = {
    ...state.board,
    state: "changed",
    changes: state.board.changes.map((change, index) =>
      index === 0 ? { ...change, status: "changed" } : change,
    ),
  };
  await page.reload();
  await expect(page.locator("[data-board-state]")).toHaveText(
    "Changed since approval",
  );
  const banner = page.locator('[data-board-banner="changed"]');
  await expect(banner).toContainText("Pricing moved since version 1");
  await expect(page.getByRole("button", { name: "Approve" })).toBeDisabled();

  // Update board: version 2, which needs approving again.
  await banner.getByRole("button", { name: "Update board" }).click();
  await expect(page.getByText("Version 2", { exact: true })).toBeVisible();
  await expect(banner).toBeHidden();
  await expect(page.getByRole("button", { name: "Approve" })).toBeEnabled();
  expect(writes.find((write) => write.method === "PATCH")?.body).toEqual({});

  // Asking for changes needs a comment.
  await page.getByRole("button", { name: "Request changes" }).click();
  const request = page.getByRole("dialog", { name: "Request changes" });
  await request.getByRole("button", { name: "Request changes" }).click();
  await expect(request.getByRole("alert")).toHaveText("Say what should change");
  await request.getByLabel("Comment").fill("The heading wraps on phones.");
  await request.getByRole("button", { name: "Request changes" }).click();
  await expect(request).toBeHidden();
  await expect(page.locator("[data-board-state]")).toHaveText(
    "Changes requested",
  );
  expect(writes.at(-1)).toMatchObject({
    url: `/api/admin/design/boards/${boardId}/request-changes`,
    body: { version: 2, comment: "The heading wraps on phones." },
  });
  const history = page.getByRole("region", { name: "Decisions" });
  await expect(history).toContainText("The heading wraps on phones.");
  await expect(history).toContainText("Version 1");
});

test("publishing sends each change through its own publish, from a board or straight from Ship", async ({
  page,
}) => {
  const decided = boardOf(true);
  decided.state = "approved";
  decided.decisions = [
    {
      id: "decision_1",
      version: 1,
      decision: "approved",
      comment: "",
      by: grace,
      createdAt: now,
    },
  ];
  const { writes } = await signedIn(page, { board: decided });
  await page.goto(`/admin/design/boards/${boardId}`);
  await page.getByRole("button", { name: "Publish" }).click();
  const dialog = page.getByRole("dialog", { name: "Publish Launch week" });
  await expect(
    dialog.getByRole("list", { name: "Changes it publishes" }),
  ).toHaveText(/Pricing.*Launch/);
  await dialog.getByRole("button", { name: "Publish 2 changes" }).click();
  await expect(dialog).toBeHidden();
  expect(writes.at(-1)).toMatchObject({
    url: "/api/admin/design/ship/publish",
    body: { board: boardId, version: decided.version },
  });
  await expect(page.locator("[data-board-state]")).toHaveText("Published");
  await expect(
    page.getByRole("region", { name: "Published", exact: true }),
  ).toHaveText(/^2 changes published .+ by Grace Hopper\.$/);
  for (const label of ["Pricing", "Launch"])
    await expect(
      page.getByRole("region", { name: label, exact: true }),
    ).toContainText("Published");
  for (const name of ["Approve", "Request changes", "Publish"])
    await expect(page.getByRole("button", { name, exact: true })).toBeHidden();

  // Straight from Ship, without a review.
  await page.goto("/admin/design?view=reviews");
  await expect(shipButton(page)).toHaveAttribute("data-ship-count", "0");
  await shipButton(page).click();
  await page.getByRole("menuitem", { name: "Publish…" }).click();
  await expect(
    page.getByRole("dialog", { name: "Publish changes" }),
  ).toContainText("Nothing to ship");
});

test("an admin asks their agent for a pull request, from Ship or a board, and the board links the one it opens", async ({
  page,
  isMobile,
}) => {
  test.slow();
  const { writes, state } = await signedIn(page, {
    board: boardOf(true, { code: [compact] }),
    code: [compact],
  });
  await page.goto("/admin/design?view=reviews");
  await shipButton(page).click();
  const item = page.getByRole("menuitem", { name: /Open a pull request/ });
  await expect(item).not.toHaveAttribute("data-disabled", "");
  await expect(item).toContainText("1 code change, through your agent");
  await item.click();
  const dialog = page.getByRole("dialog", { name: "Open a pull request" });
  await expect(dialog).toContainText(
    "Your agent commits 1 code change on its branch",
  );
  await expect(dialog).toContainText("The site never holds a GitHub token.");
  await dialog
    .getByRole("textbox", { name: "Note for your agent" })
    .fill("Base it on release/next");
  await dialog.getByRole("button", { name: "Send to your agent" }).click();
  await expect(dialog).toBeHidden();
  expect(writes.at(-1)).toEqual({
    method: "POST",
    url: "/api/admin/design/ship/pull-request",
    body: { note: "Base it on release/next" },
  });
  await expect(page.getByText("Sent to your agent")).toBeVisible();

  // From the board: its code changes, and where its pull request stands.
  await page.goto(`/admin/design/boards/${boardId}`);
  const code = page.getByRole("region", { name: "Code changes", exact: true });
  await expect(code).toContainText("Button");
  await expect(code).toContainText("button.variants/compact.tsx");
  await code.getByRole("button", { name: "Open a pull request" }).click();
  const fromBoard = page.getByRole("dialog", { name: "Open a pull request" });
  await expect(fromBoard).toContainText(
    "this board's brief, screenshots and link",
  );
  await fromBoard.getByRole("button", { name: "Send to your agent" }).click();
  await expect(fromBoard).toBeHidden();
  expect(writes.at(-1)).toMatchObject({
    url: "/api/admin/design/ship/pull-request",
    body: { board: boardId, note: "" },
  });
  await expect(code.locator('[data-pull-request="open"]')).toContainText(
    "Not opened yet",
  );
  await expect(code.getByRole("button")).toHaveCount(0);

  // The agent opens it and reports the address: the board, which checks
  // its task again while its agent has it, links it.
  const asked = state.board?.pullRequest;
  if (!state.board || !asked) throw new Error("No pull request asked for");
  state.tasks = state.tasks.map((each) =>
    each.id === asked.taskId
      ? { ...each, status: "done", prUrl, updatedAt: later }
      : each,
  );
  state.board = {
    ...state.board,
    pullRequest: {
      ...asked,
      status: "done",
      url: prUrl,
      note: "Opened from design/compact-button",
      updatedAt: later,
    },
  };
  const link = code.getByRole("link", { name: "acme/site#42" });
  await expect(link).toBeVisible({ timeout: 10_000 });
  await expect(link).toHaveAttribute("href", prUrl);
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(code.locator('[data-pull-request="done"]')).toContainText(
    "Opened from design/compact-button",
  );
  await expect(code.getByRole("button", { name: "Ask again" })).toBeVisible();
  if (isMobile) expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("a site that publishes only approved reviews keeps Publish off until the board's approved", async ({
  page,
}) => {
  const { writes } = await signedIn(page, { board: boardOf(true) });
  await page.goto("/admin/design?view=reviews");
  const setting = page.getByRole("switch", {
    name: "Publish needs an approved review",
  });
  await expect(setting).not.toBeChecked();
  await setting.click();
  await expect(setting).toBeChecked();
  expect(writes.at(-1)).toEqual({
    method: "PUT",
    url: "/api/admin/design/ship/settings",
    body: { requireApproval: true },
  });
  // Ship's own Publish is off: a board publishes, once it's approved.
  await shipButton(page).click();
  const publish = page.getByRole("menuitem", { name: /^Publish…/ });
  await expect(publish).toHaveAttribute("data-disabled", "");
  await expect(publish).toContainText(
    "Needs an approved review: publish from its board",
  );
  await page.keyboard.press("Escape");

  await page.goto(`/admin/design/boards/${boardId}`);
  const button = page.getByRole("button", { name: "Publish", exact: true });
  await expect(button).toBeDisabled();
  await expect(button).toHaveAttribute(
    "title",
    "This site publishes only approved reviews: approve version 1 first",
  );
  await expect(page.locator('[data-board-banner="approval"]')).toHaveText(
    "This site publishes only approved reviews: Publish turns on once version 1 is approved.",
  );
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Approve version 1" })
    .getByRole("button", { name: "Approve" })
    .click();
  await expect(page.locator("[data-board-state]")).toHaveText("Approved");
  await expect(button).toBeEnabled();
  await expect(page.locator('[data-board-banner="approval"]')).toHaveCount(0);
});

test("the demo viewer reads a board but can't approve, ask for changes, publish or submit", async ({
  page,
  isMobile,
}) => {
  const { writes } = await signedIn(page, {
    role: "viewer",
    board: boardOf(false),
  });
  await page.goto(`/admin/design/boards/${boardId}?shoot=true`);
  await expect(
    page.getByRole("heading", { name: "Launch week" }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "You can look at this board, not approve it, ask for changes or publish.",
    ),
  ).toBeVisible();
  // It reads each change, drawn live, and the brief.
  await expect(figure(page, "Pricing", "after")).toHaveAttribute(
    "data-drawn",
    "live",
  );
  await expect(page.getByText("A new launch page")).toBeVisible();
  for (const name of [
    "Approve",
    "Request changes",
    "Publish",
    "Take screenshots",
    "Edit",
  ])
    await expect(page.getByRole("button", { name, exact: true })).toHaveCount(
      0,
    );

  if (isMobile) expect(await overflow(page)).toBeLessThanOrEqual(0);

  // Ship, in Admin → Design, opens the boards but sends nothing. Design's
  // first load pulls in every site block it draws live: give it time.
  await page.getByRole("link", { name: "Back to reviews" }).click();
  await expect(page.locator(`[data-board="${boardId}"]`)).toBeVisible({
    timeout: 15_000,
  });
  await expect(
    page.getByRole("switch", { name: "Publish needs an approved review" }),
  ).toBeDisabled();
  await shipButton(page).click();
  for (const name of ["Submit for review…", "Publish…", "Open a pull request"])
    await expect(page.getByRole("menuitem", { name })).toHaveAttribute(
      "data-disabled",
      "",
    );
  await page.keyboard.press("Escape");
  // Nothing was written: no screenshots, no decision.
  expect(writes).toEqual([]);
});
