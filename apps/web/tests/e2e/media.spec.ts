import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  type MediaAsset,
  type MediaList,
  type MediaManifestEntry,
  type PageContent,
  starterPageContent,
} from "@repo/contracts";
import { stubShell } from "./shell";

// The API is stubbed: type checks, sizes, storage, usage and permissions are
// tested against a database and real files in apps/server
// (tests/integration/media.test.ts).
const now = "2026-11-29T10:00:00.000Z";
const megabyte = 1024 * 1024;
const pixel = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);
const placeholder =
  "data:image/webp;base64,UklGRhYAAABXRUJQVlA4IAoAAAAwAQCdASoBAAEAAUAmJaQAA3AA/v89WAAAAA==";

const runtimeErrors = new WeakMap<BrowserPage, string[]>();
test.beforeEach(async ({ page }) => {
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
  // Library files themselves: any address answers with a pixel.
  await page.route(
    (url) => url.pathname.startsWith("/media/"),
    (route) => route.fulfill({ contentType: "image/png", body: pixel }),
  );
});
test.afterEach(async ({ page }) => {
  expect(runtimeErrors.get(page) ?? []).toEqual([]);
});

const asset = (
  id: string,
  overrides: Partial<MediaAsset> = {},
): MediaAsset => ({
  id,
  kind: "image",
  visibility: "public",
  filename: "team.jpg",
  mime: "image/jpeg",
  bytes: 245_000,
  width: 2400,
  height: 1600,
  alt: "",
  focus: null,
  folder: "",
  renditions: [320, 640, 960, 1280, 1920].map((width) => ({
    width,
    height: Math.round((width * 2) / 3),
    bytes: width * 20,
  })),
  placeholder,
  color: "#6a7b8c",
  url: `/media/${id}/original.jpg`,
  src: `/media/${id}/1920.webp?v=0a1b2c3d`,
  thumb: `/media/${id}/320.webp?v=0a1b2c3d`,
  revision: "0a1b2c3d",
  uploadedBy: { id: "user_e2e", name: "Grace" },
  usedOn: [],
  video: null,
  createdAt: now,
  updatedAt: now,
  ...overrides,
});

const listOf = (
  assets: MediaAsset[],
  storage: MediaList["storage"] = { ready: true, kind: "disk", problem: null },
): MediaList => ({
  assets,
  storage,
  total: assets.length,
  page: 1,
  pageSize: 60,
  folders: [],
  counts: {
    all: assets.length,
    image: assets.filter((each) => each.kind === "image").length,
    video: 0,
    document: 0,
    captions: 0,
    font: 0,
    audio: 0,
    other: 0,
    missingAlt: assets.filter((each) => each.kind === "image" && !each.alt)
      .length,
  },
  limits: {
    image: 20 * megabyte,
    video: 100 * megabyte,
    document: 25 * megabyte,
  },
});

/** Another file as a video's poster, captions or other format. */
const linkedOf = (each: MediaAsset) => ({
  id: each.id,
  kind: each.kind,
  filename: each.filename,
  mime: each.mime,
  url: each.url,
  src: each.src,
  thumb: each.thumb,
});

const entryOf = (each: MediaAsset): MediaManifestEntry => ({
  ...(each.video && {
    video: {
      sources: [{ src: each.url, type: each.mime }],
      poster: each.video.poster?.url ?? null,
      captions: each.video.captions?.url ?? null,
      uploadedAt: each.createdAt,
    },
  }),
  width: each.width,
  height: each.height,
  alt: each.alt,
  focus: each.focus,
  placeholder: each.placeholder,
  color: each.color,
  src: each.src,
  srcset: each.renditions
    .map(
      (size) =>
        `/media/${each.id}/${size.width}.webp?v=0a1b2c3d ${size.width}w`,
    )
    .join(", "),
});

async function signedInAdmin(page: BrowserPage) {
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
        users: 12,
        admins: 1,
        newUsers30d: 3,
        organisations: 4,
        activeSubscriptions: 2,
        pastDueSubscriptions: 0,
        affiliates: 1,
        pendingApplications: 0,
        pages: 1,
        publishedPages: 0,
      },
    }),
  );
}

/** The library's routes over a list the test can change. */
async function library(page: BrowserPage, initial: MediaAsset[]) {
  const state = {
    assets: initial,
    patches: [] as unknown[],
    uploads: [] as string[],
  };
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    (url) => url.pathname === "/api/admin/media",
    async (route) => {
      const request = route.request();
      if (request.method() !== "POST") {
        const params = new URL(request.url()).searchParams;
        const kind = params.get("kind");
        const used = params.get("used");
        // The library, or the bin: never both.
        const binned = params.get("binned") === "true";
        const shown = state.assets.filter(
          (each) =>
            Boolean(each.deletedAt) === binned &&
            (!kind || each.kind === kind) &&
            (!used || each.usedOn.length > 0 === (used === "used")),
        );
        const listed = listOf(shown);
        return route.fulfill({
          json: {
            ...listed,
            counts: {
              ...listed.counts,
              binned: state.assets.filter((each) => each.deletedAt).length,
            },
          },
        });
      }
      const filename =
        new URL(request.url()).searchParams.get("filename") ?? "";
      state.uploads.push(filename);
      if (filename.endsWith(".txt"))
        return route.fulfill({
          status: 415,
          json: {
            error: {
              code: "UNSUPPORTED_MEDIA_TYPE",
              message:
                "The library doesn't recognise this type of file. Upload JPEG, PNG, WebP, AVIF, GIF, SVG, PDF, MP4 or WebM.",
              requestId: "req_e2e",
            },
          },
        });
      // The first image waits, so the tile shows its progress.
      await held;
      const created = asset("b".repeat(32), {
        filename,
        bytes: request.postDataBuffer()?.length ?? 0,
      });
      state.assets = [created, ...state.assets];
      return route.fulfill({ status: 201, json: created });
    },
  );
  await page.route(
    (url) => url.pathname === "/api/admin/media/manifest",
    (route) => {
      const ids = (
        new URL(route.request().url()).searchParams.get("ids") ?? ""
      ).split(",");
      // A video brings its poster's entry, as the server's manifest does.
      const posters = state.assets.flatMap((each) =>
        ids.includes(each.id) && each.video?.poster
          ? [each.video.poster.id]
          : [],
      );
      return route.fulfill({
        json: Object.fromEntries(
          state.assets
            .filter(
              (each) => ids.includes(each.id) || posters.includes(each.id),
            )
            .map((each) => [each.id, entryOf(each)]),
        ),
      });
    },
  );
  await page.route(
    (url) => /^\/api\/admin\/media\/[0-9a-f]{32}$/.test(url.pathname),
    (route) => {
      const id = new URL(route.request().url()).pathname.split("/").at(-1);
      const found = state.assets.find((each) => each.id === id);
      if (!found) return route.fulfill({ status: 404, json: {} });
      if (route.request().method() === "PATCH") {
        const change = route.request().postDataJSON() as Record<
          string,
          unknown
        >;
        state.patches.push(change);
        // A video's poster, captions and other format arrive as file ids.
        const { poster, captions, alternate, ...rest } = change;
        Object.assign(found, rest);
        if (found.video)
          for (const [key, value] of Object.entries({
            poster,
            captions,
            alternate,
          })) {
            if (value === undefined) continue;
            const file = state.assets.find((each) => each.id === value);
            found.video[key as "poster"] = file ? linkedOf(file) : null;
          }
      }
      return route.fulfill({ json: found });
    },
  );
  return { state, release: () => release() };
}

test("an admin uploads files with progress, describes one, and can't delete a file a page uses", async ({
  page,
}) => {
  await signedInAdmin(page);
  const used = asset("a".repeat(32), {
    filename: "office.jpg",
    alt: "The office from the street",
    usedOn: [
      {
        type: "page",
        id: "page_1",
        title: "Our team",
        path: "/team",
        edit: "/admin/pages/page_1/edit",
      },
    ],
  });
  const { state, release } = await library(page, []);

  await page.goto("/admin/media");
  await expect(
    page.getByRole("heading", { name: "No files yet" }),
  ).toBeVisible();

  // Each file shows at once; the image with its progress, the text file
  // with what was wrong and a retry.
  await page.getByLabel("Files to upload").setInputFiles([
    {
      name: "team.jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.alloc(4096, 1),
    },
    { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hi") },
  ]);
  await expect(
    page.getByRole("progressbar", { name: "Uploading team.jpg" }),
  ).toBeVisible();
  await expect(page.getByRole("alert")).toContainText(
    "The library doesn't recognise this type of file.",
  );
  await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
  release();
  const tile = page.getByRole("button", { name: /^team\.jpg, JPEG/ });
  await expect(tile).toBeVisible();
  await expect(tile).toContainText("No alt");
  expect(state.uploads).toEqual(["team.jpg", "notes.txt"]);
  await page.getByRole("button", { name: "Dismiss notes.txt" }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);

  // Alt text saves when the field is left; the tile stops asking for it.
  await tile.click();
  await expect(page).toHaveURL(/selected=b{32}/);
  const details = page.getByRole("complementary", { name: "Details" });
  await details.getByLabel("Alt text").fill("The team on the office steps");
  await details.getByLabel("Alt text").press("Tab");
  await expect
    .poll(() => state.patches)
    .toEqual([{ alt: "The team on the office steps" }]);
  await expect(tile).not.toContainText("No alt");

  // A file a page uses says where, and offers no delete.
  await details.getByRole("button", { name: "Close details" }).click();
  await expect(page).not.toHaveURL(/selected=/);
  state.assets = [...state.assets, used];
  await page.reload();
  await page.getByRole("button", { name: /^office\.jpg/ }).click();
  await expect(details.getByRole("link", { name: /Our team/ })).toHaveAttribute(
    "href",
    "/admin/pages/page_1/edit",
  );
  await expect(details).toContainText(
    "To delete it, take it off the page above first.",
  );
  await expect(
    details.getByRole("button", { name: "Delete file" }),
  ).toHaveCount(0);
});

test("an admin selects many files, filters to the unused, bins them keeping what's in use, and restores one from the bin", async ({
  page,
}) => {
  await signedInAdmin(page);
  const onTeam = {
    type: "page" as const,
    id: "page_1",
    title: "Our team",
    path: "/team",
    edit: "/admin/pages/page_1/edit",
  };
  const office = asset("a".repeat(32), {
    filename: "office.jpg",
    alt: "The office",
    usedOn: [onTeam],
  });
  const [logo, banner, draft, hero] = ["logo", "banner", "draft", "hero"].map(
    (name, index) =>
      asset(String(index + 1).repeat(32), {
        filename: `${name}.jpg`,
        alt: name,
      }),
  ) as [MediaAsset, MediaAsset, MediaAsset, MediaAsset];
  const { state } = await library(page, [office, logo, banner, draft, hero]);
  const asked: { delete: string[][]; move: unknown[]; restore: string[][] } = {
    delete: [],
    move: [],
    restore: [],
  };
  await page.route(
    (url) => url.pathname === "/api/admin/media/bulk/restore",
    (route) => {
      const { ids } = route.request().postDataJSON() as { ids: string[] };
      asked.restore.push(ids);
      for (const each of state.assets)
        if (ids.includes(each.id)) each.deletedAt = null;
      return route.fulfill({ json: { restored: ids, missing: [] } });
    },
  );
  // Select all asks the server for every file the filters show.
  await page.route(
    (url) => url.pathname === "/api/admin/media/ids",
    (route) => {
      const used = new URL(route.request().url()).searchParams.get("used");
      const files = state.assets
        .filter((each) => !used || each.usedOn.length > 0 === (used === "used"))
        .map((each) => ({ id: each.id, inUse: each.usedOn.length > 0 }));
      return route.fulfill({ json: { files, total: files.length } });
    },
  );
  // Asked before the delete, the server says what it would do. draft.jpg
  // was uploaded today, so it stays whether or not anything uses it.
  const isRecent = (each: MediaAsset) => each.filename === "draft.jpg";
  await page.route(
    (url) => url.pathname === "/api/admin/media/bulk/delete/check",
    (route) => {
      const { ids } = route.request().postDataJSON() as { ids: string[] };
      const found = state.assets.filter((each) => ids.includes(each.id));
      const inUse = found.filter((each) => each.usedOn.length > 0).length;
      const recent = found.filter(
        (each) => !each.usedOn.length && isRecent(each),
      ).length;
      return route.fulfill({
        json: {
          deletable: found.length - inUse - recent,
          inUse,
          recent,
          missing: ids.length - found.length,
        },
      });
    },
  );
  // The server decides again at delete time: hero.jpg went on a page after
  // the browser asked, so it's kept too.
  const onHome = { ...onTeam, id: "page_2", title: "Home", path: "/" };
  await page.route(
    (url) => url.pathname === "/api/admin/media/bulk/delete",
    (route) => {
      const { ids } = route.request().postDataJSON() as { ids: string[] };
      asked.delete.push(ids);
      hero.usedOn = [{ ...onHome, edit: "/admin/pages/page_2/edit" }];
      const kept = state.assets.filter(
        (each) =>
          ids.includes(each.id) && (each.usedOn.length > 0 || isRecent(each)),
      );
      const deleted = ids.filter((id) => !kept.some((each) => each.id === id));
      // To the bin: nothing is removed.
      for (const each of state.assets)
        if (deleted.includes(each.id)) each.deletedAt = now;
      return route.fulfill({
        json: {
          deleted,
          kept: kept.map(({ id, filename, usedOn }) => ({
            id,
            filename,
            why: usedOn.length ? "used" : "recent",
            usedOn,
          })),
          missing: [],
        },
      });
    },
  );
  await page.route(
    (url) => url.pathname === "/api/admin/media/bulk/move",
    (route) => {
      const body = route.request().postDataJSON() as {
        ids: string[];
        folder: string;
      };
      asked.move.push(body);
      for (const each of state.assets)
        if (body.ids.includes(each.id)) each.folder = body.folder;
      return route.fulfill({ json: { moved: body.ids, missing: [] } });
    },
  );

  await page.goto("/admin/media");
  const tile = (name: string) =>
    page.getByRole("button", { name: new RegExp(`^${name}\\.jpg, JPEG`) });
  const bar = page.getByRole("toolbar", { name: "Selected files" });
  await expect(tile("office")).toContainText("In use");
  await expect(tile("logo")).not.toContainText("In use");
  await expect(bar).toHaveCount(0);

  // A tick box, a ⌘/Ctrl-click, and a ⇧-click for the files between.
  await page.getByRole("checkbox", { name: "Select logo.jpg" }).click();
  await expect(bar).toContainText("1");
  await tile("hero").click({ modifiers: ["Shift"] });
  await expect(bar).toContainText("4");
  await tile("banner").click({ modifiers: ["ControlOrMeta"] });
  await expect(bar).toContainText("3");
  await expect(
    page.getByRole("checkbox", { name: "Select banner.jpg" }),
  ).not.toBeChecked();
  await expect(
    page.getByRole("checkbox", { name: "Select draft.jpg" }),
  ).toBeChecked();
  // Ticking never opens a file's details.
  await expect(page).not.toHaveURL(/selected=/);
  await bar.getByRole("button", { name: "Clear selection" }).click();
  await expect(bar).toHaveCount(0);

  // The Used filter is the server's, and kept in the address. Changing a
  // filter clears the ticks: a delete never takes a file that's off screen.
  await page.getByRole("checkbox", { name: "Select office.jpg" }).click();
  await expect(bar).toContainText("1");
  const used = page.getByRole("radiogroup", { name: "Used" });
  await used.getByRole("radio", { name: "Unused" }).click();
  await expect(page).toHaveURL(/used=unused/);
  await expect(bar).toHaveCount(0);
  // Back to the filter before: ticks from this one don't come along.
  await page.getByRole("checkbox", { name: "Select logo.jpg" }).click();
  await expect(bar).toContainText("1");
  await page.goBack();
  await expect(page).not.toHaveURL(/used=/);
  await expect(bar).toHaveCount(0);
  await page.goForward();
  await expect(page).toHaveURL(/used=unused/);
  await expect(tile("office")).toHaveCount(0);
  await expect(tile("logo")).toBeVisible();
  await used.getByRole("radio", { name: "In use" }).click();
  await expect(tile("office")).toBeVisible();
  await expect(tile("logo")).toHaveCount(0);
  await used.getByRole("radio", { name: "Any use" }).click();
  await expect(page).not.toHaveURL(/used=/);

  // Select all, then Delete: asked once, saying what will be kept.
  await page.getByRole("button", { name: "Select all" }).click();
  await expect(bar).toContainText("5");
  await bar.getByRole("button", { name: "Delete" }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText("Move 5 files to the bin?");
  await expect(confirm).toContainText(
    "1 is in use and 1 was uploaded in the last day, so they'll be kept. The other 3 go to the bin and keep working for 30 days, then they're removed.",
  );
  await confirm.getByRole("button", { name: "Move to bin" }).click();

  // What went, and each kept file with where it's used.
  const report = page.getByRole("dialog");
  await expect(report).toContainText("2 files moved to the bin, 3 kept");
  expect(asked.delete).toEqual([
    [office.id, logo.id, banner.id, draft.id, hero.id],
  ]);
  await expect(
    report
      .getByRole("list", { name: "Where office.jpg is used" })
      .getByRole("link", { name: "Our team" }),
  ).toHaveAttribute("href", "/admin/pages/page_1/edit");
  await expect(
    report
      .getByRole("list", { name: "Where hero.jpg is used" })
      .getByRole("link", { name: "Home" }),
  ).toHaveAttribute("href", "/admin/pages/page_2/edit");
  await expect(
    report.getByRole("listitem").filter({ hasText: "draft.jpg" }),
  ).toContainText("Uploaded in the last day");
  await report.getByRole("button", { name: "Done" }).click();
  await expect(tile("logo")).toHaveCount(0);
  await expect(tile("hero")).toContainText("In use");
  // The kept files stay ticked, to move or try again.
  await expect(bar).toContainText("3");

  // Move to a new folder.
  await bar.getByRole("button", { name: "Move" }).click();
  const move = page.getByRole("dialog");
  await expect(move).toContainText("Move 3 files");
  await move.getByLabel("New folder").fill("Brand");
  await move.getByRole("button", { name: "Move" }).click();
  await expect(page.getByText("3 files moved to Brand")).toBeVisible();
  expect(asked.move).toEqual([
    { ids: [office.id, draft.id, hero.id], folder: "Brand" },
  ]);
  await expect(bar).toHaveCount(0);

  // The bin: what went there, when each is removed, and Restore.
  await page.getByRole("button", { name: /^Bin/ }).click();
  await expect(page).toHaveURL(/bin=true/);
  await expect(page.getByText("Files in the bin still work")).toBeVisible();
  // A tile says when the file will go, not that it has, and why it might
  // not, on hover.
  await expect(tile("logo")).toContainText(/Will be removed \d+ \w+/);
  await expect(tile("logo").getByText(/Will be removed/)).toHaveAttribute(
    "title",
    /removed for good on \d+ \w+.*put back in the library instead/,
  );
  await expect(tile("banner")).toBeVisible();
  await expect(tile("office")).toHaveCount(0);
  // Only the search and the kind filter the bin.
  await expect(page.getByRole("radiogroup", { name: "Used" })).toHaveCount(0);
  await expect(page.getByRole("radiogroup", { name: "Kind" })).toBeVisible();
  // Restore from the selection bar.
  await page.getByRole("checkbox", { name: "Select logo.jpg" }).click();
  await expect(bar.getByRole("button", { name: "Delete" })).toHaveCount(0);
  await bar.getByRole("button", { name: "Restore" }).click();
  await expect(page.getByText("1 file restored")).toBeVisible();
  expect(asked.restore).toEqual([[logo.id]]);
  await expect(tile("logo")).toHaveCount(0);
  await expect(bar).toHaveCount(0);
  // Restore one file from its own tile, without ticking it, and the last
  // from its details. An empty bin leads back to the library.
  await page.getByRole("button", { name: "Restore banner.jpg" }).click();
  await expect(tile("banner")).toHaveCount(0);
  expect(asked.restore).toEqual([[logo.id], [banner.id]]);
  await expect(
    page.getByRole("heading", { name: "Nothing in the bin" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Back to the library" }).click();
  await expect(page).not.toHaveURL(/bin=/);
  await expect(tile("banner")).toBeVisible();
  await page.goBack();
  // Back in the library, they're there again.
  await page.getByRole("button", { name: /^Bin/ }).click();
  await expect(page).not.toHaveURL(/bin=/);
  await expect(tile("logo")).toBeVisible();
  await expect(tile("banner")).toBeVisible();
});

test("an admin selects with the keyboard, replaces a file everywhere it's used, and empties the bin", async ({
  page,
}) => {
  await signedInAdmin(page);
  const onTeam = {
    type: "page" as const,
    id: "page_1",
    title: "Our team",
    path: "/team",
    edit: "/admin/pages/page_1/edit",
  };
  const inPost = {
    type: "community" as const,
    id: "post_1",
    title: "Look at this (community)",
    path: "",
    edit: "/admin/community",
  };
  const office = asset("a".repeat(32), {
    filename: "office.jpg",
    alt: "The office",
    usedOn: [onTeam, inPost],
  });
  const banner = asset("1".repeat(32), { filename: "banner.jpg", alt: "b" });
  const old = asset("2".repeat(32), {
    filename: "old.jpg",
    alt: "o",
    deletedAt: now,
  });
  const stale = asset("3".repeat(32), {
    filename: "stale.jpg",
    alt: "s",
    deletedAt: now,
  });
  const stuck = asset("6".repeat(32), {
    filename: "stuck.jpg",
    alt: "s",
    deletedAt: now,
  });
  const shown = asset("4".repeat(32), {
    filename: "shown.jpg",
    alt: "s",
    usedOn: [onTeam],
  });
  const members = asset("5".repeat(32), {
    filename: "members.jpg",
    alt: "m",
    visibility: "private",
  });
  const { state } = await library(page, [
    office,
    banner,
    shown,
    members,
    old,
    stale,
    stuck,
  ]);
  const asked: { replace: unknown[]; empty: number } = {
    replace: [],
    empty: 0,
  };
  await page.route(
    (url) => url.pathname === "/api/admin/media/ids",
    (route) =>
      route.fulfill({
        json: {
          files: state.assets
            .filter((each) => !each.deletedAt)
            .map((each) => ({ id: each.id, inUse: each.usedOn.length > 0 })),
          total: 4,
        },
      }),
  );
  await page.route(
    (url) => url.pathname === `/api/admin/media/${office.id}/uses/replace`,
    (route) => {
      if (route.request().method() === "GET")
        return route.fulfill({
          // The page changes in part: it's in both lists.
          json: {
            rewritten: [onTeam],
            manual: [onTeam, inPost],
            blocked: [],
          },
        });
      asked.replace.push(route.request().postDataJSON());
      office.usedOn = [onTeam, inPost];
      banner.usedOn = [onTeam];
      return route.fulfill({
        json: { changed: [onTeam], left: [onTeam, inPost] },
      });
    },
  );
  // old.jpg goes for good; stale.jpg turns out to be in use and comes
  // back; stuck.jpg can't be removed, and is met again by the next request.
  await page.route(
    (url) => url.pathname === "/api/admin/media/bin/empty",
    (route) => {
      asked.empty += 1;
      state.assets = state.assets.filter((each) => each.id !== old.id);
      stale.deletedAt = null;
      const failed = [
        { id: stuck.id, filename: "stuck.jpg", message: "The store said no." },
      ];
      return route.fulfill({
        json:
          asked.empty === 1
            ? {
                purged: 1,
                restored: [
                  { id: stale.id, filename: "stale.jpg", usedOn: [onTeam] },
                ],
                failed,
                left: 1,
              }
            : { purged: 0, restored: [], failed, left: 1 },
      });
    },
  );

  await page.goto("/admin/media");
  const tile = (name: string) =>
    page.getByRole("button", { name: new RegExp(`^${name}\\.jpg, JPEG`) });
  const bar = page.getByRole("toolbar", { name: "Selected files" });
  await expect(tile("office")).toBeVisible();

  // ⌘/Ctrl+A ticks what the filters show; Escape clears.
  await page.keyboard.press("ControlOrMeta+a");
  await expect(bar).toContainText("4");
  await page.keyboard.press("Escape");
  await expect(bar).toHaveCount(0);

  // Replace everywhere, from the file's details: pick the other file, see
  // what changes and what's left to do by hand, confirm.
  await tile("office").click();
  const details = page.getByRole("complementary", { name: "Details" });
  await details.getByRole("button", { name: "Replace everywhere…" }).click();
  const picker = page.getByRole("dialog");
  // The picker marks what's in use, and says where on hover. It doesn't
  // offer the file itself, or a private file a page couldn't show.
  const marked = picker.getByRole("button", { name: /^shown\.jpg/ });
  await expect(marked).toContainText("In use");
  await expect(marked.getByText("In use")).toHaveAttribute(
    "title",
    "Used on Our team",
  );
  await expect(
    picker.getByRole("button", { name: /^office\.jpg/ }),
  ).toHaveCount(0);
  await expect(
    picker.getByRole("button", { name: /^members\.jpg/ }),
  ).toHaveCount(0);
  // It says what a replace does to pages open elsewhere, and that it
  // isn't undone.
  await picker.getByRole("button", { name: /^banner\.jpg/ }).dblclick();
  const plan = page.getByRole("dialog");
  await expect(plan).toContainText("Replace office.jpg with banner.jpg?");
  // It promises a refused save only where an editor checks, and says to
  // reload everything else.
  await expect(plan).toContainText(
    "A page, component, form, answer, glossary term, course, newsletter post, product or category (or a translation of one) that's open in an editor elsewhere is refused its next save until it's reloaded",
  );
  await expect(plan).toContainText(
    "Nothing else checks: reload any other admin tab you have open before you save there.",
  );
  await expect(plan).toContainText(
    "An older version of a page restored later shows banner.jpg too",
  );
  await expect(plan).toContainText("There's no undo");
  await expect(
    plan
      .getByRole("list", { name: "Places that will change" })
      .getByRole("link", { name: "Our team" }),
  ).toHaveAttribute("href", "/admin/pages/page_1/edit");
  // A place that changes in part is in both lists, and says so.
  await expect(
    plan
      .getByRole("list", { name: "Places that will change" })
      .getByRole("link", { name: "Our team (in part)" }),
  ).toBeVisible();
  await expect(plan).toContainText("Change these by hand (2)");
  await expect(
    plan
      .getByRole("list", { name: "Places to change by hand" })
      .getByRole("link", { name: "Our team" }),
  ).toBeVisible();
  await plan.getByRole("button", { name: "Replace in 1 place" }).click();
  await expect(
    page.getByText("Replaced in 1 place. 2 places still use office.jpg"),
  ).toBeVisible();
  expect(asked.replace).toEqual([{ with: banner.id }]);
  await details.getByRole("button", { name: "Close details" }).click();

  // Empty the bin now: asked once, saying a file in use is kept.
  await page.getByRole("button", { name: /^Bin/ }).click();
  await expect(tile("old")).toBeVisible();
  // A binned file's details say where it stands, first thing, with Restore.
  await tile("old").click();
  await expect(details).toContainText("In the bin");
  await expect(details).toContainText(/It will be removed for good on \d+ \w+/);
  await expect(details.getByRole("button", { name: "Restore" })).toBeVisible();
  await expect(
    details.getByRole("button", { name: "Delete file" }),
  ).toHaveCount(0);
  await details.getByRole("button", { name: "Close details" }).click();
  await page.getByRole("button", { name: "Empty the bin" }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText("Empty the bin of 3 files?");
  await expect(confirm).toContainText(
    "a file something uses isn't removed, and goes back to the library",
  );
  await confirm.getByRole("button", { name: "Empty the bin" }).click();
  // The file that failed twice is said once, and nothing else is "still
  // in the bin".
  await expect(
    page.getByText(
      "1 file removed for good. 1 file was in use and is back in the library: stale.jpg. 1 file couldn't be removed and is still in the bin: stuck.jpg. The store said no.",
      { exact: true },
    ),
  ).toBeVisible();
  expect(asked.empty).toBe(2);
  await expect(tile("stuck")).toBeVisible();
  await expect(tile("old")).toHaveCount(0);
});

test("the In use mark arrives by itself when the first answer was a moment behind", async ({
  page,
}) => {
  await signedInAdmin(page);
  const office = asset("a".repeat(32), {
    filename: "office.jpg",
    alt: "The office",
    usedOn: [
      {
        type: "page",
        id: "page_1",
        title: "Our team",
        path: "/team",
        edit: "/admin/pages/page_1/edit",
      },
    ],
  });
  let asks = 0;
  // The first answer comes from an older reading of what's used, and says
  // so; the page asks again without being told to.
  await page.route(
    (url) => url.pathname === "/api/admin/media",
    (route) => {
      asks += 1;
      return route.fulfill({
        json:
          asks === 1
            ? { ...listOf([{ ...office, usedOn: [] }]), usageBehind: true }
            : listOf([office]),
      });
    },
  );
  await page.goto("/admin/media");
  const tile = page.getByRole("button", { name: /^office\.jpg, JPEG/ });
  await expect(tile).toBeVisible();
  await expect(tile).toContainText("In use");
  expect(asks).toBeGreaterThanOrEqual(2);
});

test("without a bucket or MEDIA_DIR in production, the library says so and offers no upload", async ({
  page,
}) => {
  await signedInAdmin(page);
  const problem =
    "Set S3_BUCKET, S3_ENDPOINT, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY on the server for a bucket (a Railway Bucket, S3 or R2), or MEDIA_DIR for a folder on a persistent volume.";
  const storage = { ready: false, kind: "disk" as const, problem };
  let assets: MediaAsset[] = [];
  await page.route(
    (url) => url.pathname === "/api/admin/media",
    (route) => route.fulfill({ json: listOf(assets, storage) }),
  );

  await page.goto("/admin/media");
  await expect(
    page.getByRole("heading", { name: "Media storage needs setting up" }),
  ).toBeVisible();
  await expect(page.getByText(problem)).toBeVisible();
  await expect(page.getByRole("link", { name: "Open Setup" })).toHaveAttribute(
    "href",
    "/admin/setup",
  );
  await expect(page.getByLabel("Files to upload")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Upload" })).toHaveCount(0);

  // Files kept before still show, under a warning.
  assets = [asset("e".repeat(32), { filename: "old.jpg" })];
  await page.reload();
  await expect(page.getByRole("button", { name: /^old\.jpg/ })).toBeVisible();
  await expect(
    page.getByText("Uploads are off: media storage needs setting up"),
  ).toBeVisible();
  await expect(page.getByLabel("Files to upload")).toHaveCount(0);
});

test("an admin picks a library image for an Image layer in the editor", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "The Insert panel needs a wide screen",
  );
  await signedInAdmin(page);
  const photo = asset("c".repeat(32), {
    filename: "lounge.jpg",
    alt: "Armchairs by a tall window",
    focus: { x: 0.25, y: 0.75 },
  });
  await library(page, [photo]);
  let draft = {
    id: "page_2",
    slug: "launch",
    title: "Launch",
    description: "",
    status: "draft",
    hasUnpublishedChanges: true,
    publishedAt: null as string | null,
    updatedAt: now,
    updatedBy: "user_e2e",
    content: starterPageContent("Launch"),
  };
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages: [draft] } }),
  );
  await page.route(`**/api/admin/pages/${draft.id}`, (route) => {
    if (route.request().method() === "PATCH")
      draft = {
        ...draft,
        ...route.request().postDataJSON(),
        hasUnpublishedChanges: true,
      };
    return route.fulfill({ json: draft });
  });

  await page.goto(`/admin/pages/${draft.id}/edit`);
  await expect(page.getByRole("status")).toHaveText("Saved");
  const layers = page.getByRole("navigation", { name: "Layers" });
  await layers.getByRole("button", { name: /^Section/ }).click();
  await page.getByRole("tab", { name: "Insert" }).click();
  await page.getByRole("button", { name: "Image", exact: true }).click();

  await page
    .getByRole("button", { name: "Choose image from the library" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Choose an image" });
  await dialog.getByRole("button", { name: /^lounge\.jpg/ }).click();
  await dialog.getByRole("button", { name: "Use image" }).click();
  await expect(dialog).toHaveCount(0);

  // The canvas shows it as visitors will: every size, the library's alt
  // text and the focal point.
  const image = page.locator('[data-block="image"] img').last();
  await expect(image).toHaveAttribute("src", photo.src);
  await expect(image).toHaveAttribute("srcset", /320\.webp\?v=0a1b2c3d 320w/);
  await expect(image).toHaveAttribute("alt", photo.alt);
  await expect(image).toHaveCSS("object-position", "25% 75%");
  // Not `sizes="auto"`: that would give an image sized by its own content
  // a 300 × 150 box.
  await expect(image).toHaveAttribute("sizes", "100vw");
  await expect(page.getByLabel("Alt text", { exact: true })).toHaveAttribute(
    "placeholder",
    photo.alt,
  );
  await expect(page.getByRole("status")).toHaveText("Saved");
  expect(JSON.stringify(draft.content)).toContain(photo.url);
});

test("an admin plays a library video in a Video block, gives it captions and makes it a clip", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "The Insert panel needs a wide screen",
  );
  await signedInAdmin(page);
  const poster = asset("c".repeat(32), {
    filename: "tour-poster.jpg",
    width: 1728,
    height: 1080,
  });
  const captions = asset("d".repeat(32), {
    kind: "captions",
    filename: "tour.vtt",
    mime: "text/vtt",
    bytes: 420,
    width: null,
    height: null,
    renditions: [],
    placeholder: null,
    color: null,
    url: `/media/${"d".repeat(32)}/original.vtt`,
    src: `/media/${"d".repeat(32)}/original.vtt`,
    thumb: `/media/${"d".repeat(32)}/original.vtt`,
  });
  const tour = asset("a".repeat(32), {
    kind: "video",
    filename: "tour.mp4",
    mime: "video/mp4",
    bytes: 4_200_000,
    width: null,
    height: null,
    alt: "The dashboard's charts filling in",
    renditions: [],
    placeholder: null,
    color: null,
    url: `/media/${"a".repeat(32)}/original.mp4`,
    src: `/media/${"a".repeat(32)}/original.mp4`,
    thumb: poster.thumb,
    video: { poster: linkedOf(poster), captions: null, alternate: null },
  });
  const { state } = await library(page, [tour, poster, captions]);
  let draft = {
    id: "page_3",
    slug: "tour",
    title: "Tour",
    description: "",
    status: "draft",
    hasUnpublishedChanges: true,
    publishedAt: null as string | null,
    updatedAt: now,
    updatedBy: "user_e2e",
    content: starterPageContent("Tour"),
  };
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages: [draft] } }),
  );
  await page.route(`**/api/admin/pages/${draft.id}`, (route) => {
    if (route.request().method() === "PATCH")
      draft = {
        ...draft,
        ...route.request().postDataJSON(),
        hasUnpublishedChanges: true,
      };
    return route.fulfill({ json: draft });
  });
  const saved = () =>
    Object.values(draft.content).find(
      (node) => node.type.resolvedName === "VideoEmbed",
    )?.props;

  await page.goto(`/admin/pages/${draft.id}/edit`);
  await expect(page.getByRole("status")).toHaveText("Saved");
  const layers = page.getByRole("navigation", { name: "Layers" });
  await layers.getByRole("button", { name: /^Section/ }).click();
  await page.getByRole("tab", { name: "Insert" }).click();
  await page.getByRole("button", { name: /^Video/ }).click();

  // Library opens the picker, which lists videos only.
  await page.getByRole("radio", { name: "Library" }).click();
  const dialog = page.getByRole("dialog", { name: "Choose a video" });
  await expect(
    dialog.getByRole("button", { name: /^tour\.mp4/ }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: /^tour-poster\.jpg/ }),
  ).toHaveCount(0);
  await dialog.getByRole("button", { name: /^tour\.mp4/ }).click();
  await dialog.getByRole("button", { name: "Use video" }).click();
  await expect(dialog).toHaveCount(0);

  // The canvas shows the video's poster and never loads the video itself.
  const block = page.locator('[data-block="video"]');
  await expect(block.locator(".lp-libvideo img")).toHaveAttribute(
    "srcset",
    /320\.webp\?v=0a1b2c3d 320w/,
  );
  await expect(block.locator("video")).toHaveCount(0);
  await expect(page.getByRole("status")).toHaveText("Saved");
  expect(saved()).toMatchObject({ src: tour.url, url: "", ratio: "auto" });

  // The inspector: the video, its own buttons, then its poster and captions.
  await expect(page.getByText("tour.mp4", { exact: true })).toBeVisible();
  await expect(page.getByText("On its own")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Choose a video from the library" }),
  ).toHaveText("Replace");
  await expect(page.getByText("tour-poster.jpg")).toBeVisible();
  await page
    .getByRole("button", { name: "Choose the captions from the library" })
    .click();
  const picker = page.getByRole("dialog", { name: "Choose captions" });
  await picker.getByRole("button", { name: /^tour\.vtt/ }).click();
  await picker.getByRole("button", { name: "Use captions" }).click();
  await expect(picker).toHaveCount(0);
  await expect(page.getByText("With captions")).toBeVisible();
  await expect(page.getByText("tour.vtt", { exact: true })).toBeVisible();
  expect(state.patches).toContainEqual({ captions: captions.id });

  // As a clip: muted and looping, with its own pause button.
  await page.getByRole("radio", { name: "As a clip" }).click();
  await expect(
    page.getByText(/Muted and looping while it's on screen/),
  ).toBeVisible();
  await expect(block.locator(".lp-libvideo")).toHaveAttribute(
    "data-clip",
    "true",
  );
  await expect(page.getByRole("status")).toHaveText("Saved");
  expect(saved()).toMatchObject({ src: tour.url, clip: true });

  // Back to a link: the library video and its clip setting go.
  await page.getByRole("radio", { name: "Link" }).click();
  await expect(page.getByRole("status")).toHaveText("Saved");
  expect(saved()?.src).toBeUndefined();
  expect(saved()?.clip).toBeUndefined();
  expect(saved()?.ratio).toBe("16 / 9");
});

test("a published page renders library images with sizes, dimensions and a placeholder", async ({
  page,
}) => {
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  const photo = asset("d".repeat(32), { alt: "The team on the office steps" });
  const content: PageContent = starterPageContent("Our team");
  content.photo = {
    type: { resolvedName: "Image" },
    isCanvas: false,
    props: { src: photo.url, alt: "", eager: true },
    displayName: "Image",
    custom: {},
    hidden: false,
    nodes: [],
    linkedNodes: {},
    parent: "hero",
  };
  content.hero?.nodes.push("photo");
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: {
          page: {
            slug: "team",
            title: "Our team",
            description: "",
            content,
            publishedAt: now,
          },
          header: null,
          footer: null,
          media: { [photo.id]: entryOf(photo) },
        },
      }),
  );
  await page.goto("/team");
  const image = page.getByRole("img", { name: photo.alt });
  await expect(image).toHaveAttribute("srcset", /1920\.webp\?v=0a1b2c3d 1920w/);
  await expect(image).toHaveAttribute("sizes", "100vw");
  await expect(image).toHaveAttribute("width", "2400");
  await expect(image).toHaveAttribute("height", "1600");
  await expect(image).toHaveAttribute("fetchpriority", "high");
  await expect(image).toHaveAttribute("loading", "eager");
  expect(
    await image.evaluate(
      (element) => getComputedStyle(element).backgroundImage,
    ),
  ).toContain("data:image/webp");
});
