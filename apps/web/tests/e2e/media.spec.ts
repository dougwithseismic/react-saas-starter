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
        const kind = new URL(request.url()).searchParams.get("kind");
        const shown = state.assets.filter(
          (each) => !kind || each.kind === kind,
        );
        return route.fulfill({ json: listOf(shown) });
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
