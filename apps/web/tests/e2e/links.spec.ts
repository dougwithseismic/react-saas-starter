import { expect, type Page, test } from "@playwright/test";
import {
  type AdminCourse,
  defaultLinkRotation,
  defaultQrDesign,
  emptyLinkPreview,
  type LinkDetail,
  type LinkStats,
  type LinksReport,
  type LinkVariantResults,
  type RotationResults,
  type ShareLink,
  type ShortLink,
} from "@repo/contracts";
import { stubShell } from "./shell";

// The API is stubbed: the redirect, attribution, swaps, QR decoding and
// health are tested against a database in apps/server
// (tests/integration/short-links.test.ts).
const now = "2026-12-09T10:00:00.000Z";
const origin = "http://localhost:4404";
const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#fff"/><rect width="4" height="4" fill="#141b33"/></svg>';

function link(overrides: Partial<ShortLink> & Pick<ShortLink, "id" | "key">) {
  const destination = overrides.destination ?? "/pricing";
  return {
    url: `${origin}/go/${overrides.key}`,
    qrUrl: `${origin}/go/${overrides.key}?qr`,
    title: "",
    destination,
    utm: {},
    finalUrl: `${origin}${destination}`,
    tags: [],
    expiresAt: null,
    maxClicks: null,
    fallback: null,
    expired: false,
    archived: false,
    qr: defaultQrDesign,
    preview: emptyLinkPreview,
    targets: {},
    rotation: defaultLinkRotation,
    pin: null,
    targetPins: {},
    pinProblem: null,
    follows: null,
    health: { state: "ok", status: 200, reason: null, checkedAt: now },
    total: 0,
    swaps: 0,
    recent: { clicks: 0, scans: 0, revenue: [] },
    createdAt: now,
    updatedAt: now,
    ...overrides,
  } satisfies ShortLink;
}

const menu = link({
  id: "link_menu",
  key: "spring-menu",
  title: "Table cards, spring",
  tags: ["Print"],
  total: 41,
  recent: {
    clicks: 12,
    scans: 29,
    revenue: [{ currency: "gbp", amount: 12_900 }],
  },
});
const deck = link({
  id: "link_deck",
  key: "deck",
  title: "Partner deck",
  destination: "https://example.com/partners",
  health: {
    state: "broken",
    status: 404,
    reason: "It answered 404",
    checkedAt: now,
  },
});

const session = (role: "admin" | "viewer") => ({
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
});

/** A course whose Share button the specs press. */
const course: AdminCourse = {
  id: "course_pricing",
  slug: "pricing-for-founders",
  title: "Pricing for founders",
  summary: "Price an offer people say yes to.",
  about: "",
  cover: null,
  teachers: [],
  outcomes: [],
  faq: [],
  followUp: null,
  certificates: false,
  seoTitle: "",
  seoDescription: "",
  status: "published",
  access: { free: true, email: false, plans: [], feature: null, level: null },
  modules: [],
  sample: false,
  enrolments: 0,
  createdAt: now,
  updatedAt: now,
  publishedAt: now,
};

async function stub(
  page: Page,
  role: "admin" | "viewer" = "admin",
  extra: ShortLink[] = [],
) {
  await stubShell(page);
  await page.route("**/api/admin/**", (route) =>
    route.fulfill({ status: 404, json: { message: "Not stubbed" } }),
  );
  await page.route("**/api/admin/courses", (route) =>
    route.fulfill({ json: { courses: [] } }),
  );
  await page.route(`**/api/admin/courses/${course.id}`, (route) =>
    route.fulfill({ json: course }),
  );
  const links = new Map<string, ShortLink>([
    [menu.id, menu],
    [deck.id, deck],
    ...extra.map((each) => [each.id, each] as const),
  ]);
  const history = new Map<string, LinkDetail["history"]>([
    [
      menu.id,
      [
        {
          id: "change_1",
          from: null,
          to: "/pricing",
          source: "created",
          at: now,
          by: { name: "Grace", email: "admin@example.com" },
        },
      ],
    ],
    [deck.id, []],
  ]);
  const writes: { method: string; path: string; body: unknown }[] = [];
  const detail = (id: string): LinkDetail => ({
    link: links.get(id) as ShortLink,
    history: history.get(id) ?? [],
    swaps: [],
  });
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: session(role) }),
  );
  await page.route("**/api/admin/links**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^\/api\/admin\/links/, "");
    const method = request.method();
    if (method !== "GET")
      writes.push({ method, path, body: request.postDataJSON() });
    if (path === "" && method === "GET") {
      const q = url.searchParams.get("q")?.toLowerCase() ?? "";
      const list = [...links.values()].filter(
        (each) =>
          !each.archived &&
          (each.title.toLowerCase().includes(q) || each.key.includes(q)),
      );
      return route.fulfill({
        json: {
          links: list,
          tags: ["Print"],
          counts: { live: list.length, archived: 0 },
        },
      });
    }
    if (path === "" && method === "POST") {
      const body = request.postDataJSON() as {
        destination: string;
        key: string;
        title: string;
      };
      const made = link({
        id: "link_new",
        key: body.key || "x7k2pq",
        title: body.title,
        destination: body.destination,
      });
      links.set(made.id, made);
      history.set(made.id, [
        {
          id: "change_new",
          from: null,
          to: made.destination,
          source: "created",
          at: now,
          by: { name: "Grace", email: "admin@example.com" },
        },
      ]);
      return route.fulfill({ status: 201, json: detail(made.id) });
    }
    if (path === "/import") {
      const { csv } = request.postDataJSON() as { csv: string };
      // The server's say: "deck" is taken; the rest of the file's good rows
      // are made.
      const made = csv
        .split("\n")
        .slice(1)
        .map((line) => line.split(","))
        .filter(
          ([key, destination]) =>
            key && key !== "deck" && destination?.startsWith("/"),
        );
      for (const [key, destination, title] of made) {
        const id = `link_${key}`;
        links.set(id, link({ id, key: key as string, destination, title }));
      }
      return route.fulfill({
        json: {
          added: made.length,
          refused: [
            {
              line: 3,
              text: "deck, /elsewhere, Taken",
              reason: 'Key: "deck" is taken by another link',
            },
          ],
        },
      });
    }
    if (path === "/export.csv")
      return route.fulfill({
        body: "Key,Destination\r\nspring-menu,/pricing\r\n",
        headers: {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": 'attachment; filename="links-2026-12-09.csv"',
        },
      });
    if (path === "/share") {
      const subject = {
        kind: "course" as const,
        id: course.id,
        title: course.title,
        path: `/courses/${course.slug}`,
      };
      const shared = links.get("link_share") ?? null;
      if (method === "GET" || shared)
        return route.fulfill({
          json: { subject, link: shared } satisfies ShareLink,
        });
      const made = link({
        id: "link_share",
        key: course.slug,
        title: course.title,
        destination: subject.path,
        utm: { campaign: course.slug },
        follows: subject,
      });
      links.set(made.id, made);
      history.set(made.id, []);
      return route.fulfill({
        status: 201,
        json: { subject, link: made } satisfies ShareLink,
      });
    }
    const rotation = path.match(/^\/([^/]+)\/rotation(\/winner)?$/);
    if (rotation) {
      const id = rotation[1] as string;
      const current = links.get(id) as ShortLink;
      if (rotation[2]) {
        const { arm } = request.postDataJSON() as { arm: string };
        const to =
          current.rotation.arms.find((each) => each.key === arm)?.destination ??
          current.destination;
        links.set(id, {
          ...current,
          destination: to,
          rotation: { ...current.rotation, on: false },
        });
        history.set(id, [
          {
            id: `change_${Date.now()}`,
            from: current.destination,
            to,
            source: "winner",
            at: now,
            by: { name: "Grace", email: "admin@example.com" },
          },
          ...(history.get(id) ?? []),
        ]);
        return route.fulfill({ json: detail(id) });
      }
      const arms = [
        {
          key: "a",
          destination: current.destination,
          visitors: 240,
          conversions: 12,
        },
        ...current.rotation.arms.map((arm) => ({
          key: arm.key,
          destination: arm.destination,
          visitors: 236,
          conversions: 31,
        })),
      ];
      return route.fulfill({
        json: {
          on: current.rotation.on,
          allocation: current.rotation.allocation,
          reward: current.rotation.reward,
          startedAt: now,
          currency: null,
          arms: arms.map((arm, index) => ({
            ...arm,
            weight: 50,
            rate: arm.conversions / arm.visitors,
            payers: 0,
            revenue: 0,
            revenuePerVisitor: 0,
            best: index === 0 ? 0.02 : 0.98,
            share: 0.5,
          })),
          winner: arms.length > 1 ? "b" : null,
          minVisitors: 100,
        } satisfies RotationResults,
      });
    }
    if (path === "/destinations")
      return route.fulfill({
        json: {
          destinations: [
            {
              path: "/pricing",
              title: "Pricing",
              description: "Plans for every size of team",
              kind: "page",
              // Its running test, for the Variant field (PRD 149).
              tests: [
                {
                  id: "exp_pricing",
                  name: "Pricing headline",
                  status: "running",
                  variants: [
                    { key: "a", name: "Control" },
                    { key: "b", name: "Shorter headline" },
                  ],
                },
              ],
            },
            { path: "/blog/launch", title: "We launched", kind: "post" },
            { path: "/products/mug", title: "Mug", kind: "product" },
          ],
        },
      });
    if (path === "/qr-preview") {
      const frame = url.searchParams.get("frame") ?? "";
      return route.fulfill({
        json: {
          svg,
          problems:
            url.searchParams.get("color") === "#eeeeee" && frame === ""
              ? ["The code's colour is too light against its background."]
              : [],
        },
      });
    }
    const stats = path.match(/^\/([^/]+)\/stats$/);
    if (stats) {
      const range = (url.searchParams.get("range") ??
        "30d") as LinkStats["range"];
      return route.fulfill({
        json: {
          range,
          bucket: range === "7d" || range === "30d" ? "day" : "month",
          series: [
            { at: "2026-12-08", clicks: 4, scans: 9 },
            { at: "2026-12-09", clicks: 8, scans: 20 },
          ],
          totals: { clicks: 12, scans: 29, unique: 33 },
          referrers: [{ name: "instagram.com", count: 10 }],
          countries: [{ name: "GB", count: 30 }],
          devices: [{ name: "Phone", count: 35 }],
          systems: [{ name: "iOS", count: 30 }],
          browsers: [{ name: "Safari", count: 30 }],
          conversions: {
            signups: 3,
            subscriptions: 1,
            orders: 2,
            revenue: [{ currency: "gbp", amount: 12_900 }],
          },
        } satisfies LinkStats,
      });
    }
    const variants = path.match(/^\/([^/]+)\/variants$/);
    if (variants) {
      const pin = links.get(variants[1] as string)?.pin ?? null;
      return route.fulfill({
        json: {
          tests: [
            {
              experimentId: "exp_pricing",
              name: "Pricing headline",
              status: "running",
              pageSlug: "pricing",
              pinned:
                pin?.experimentId === "exp_pricing" ? pin.variantKey : null,
              variants: [
                {
                  key: "a",
                  name: "Control",
                  visitors: 40,
                  conversions: 2,
                  pinnedVisitors: 0,
                },
                {
                  key: "b",
                  name: "Shorter headline, with a name long enough to wrap on a phone",
                  visitors: 55,
                  conversions: 8,
                  pinnedVisitors: 31,
                },
              ],
            },
          ],
        } satisfies LinkVariantResults,
      });
    }
    const restore = path.match(/^\/([^/]+)\/history\/([^/]+)\/restore$/);
    if (restore) {
      const id = restore[1] as string;
      const to =
        history.get(id)?.find((change) => change.id === restore[2])?.to ?? "/";
      links.set(id, { ...(links.get(id) as ShortLink), destination: to });
      history.set(id, [
        {
          id: `change_${Date.now()}`,
          from: null,
          to,
          source: "restore",
          at: now,
          by: null,
        },
        ...(history.get(id) ?? []),
      ]);
      return route.fulfill({ json: detail(id) });
    }
    const one = path.match(/^\/([^/]+)$/);
    if (one) {
      const id = one[1] as string;
      if (method === "PATCH") {
        const body = request.postDataJSON() as Partial<ShortLink>;
        const before = links.get(id) as ShortLink;
        const after = {
          ...before,
          ...body,
          updatedAt: new Date().toISOString(),
        };
        links.set(id, after);
        if (body.destination && body.destination !== before.destination)
          history.set(id, [
            {
              id: `change_${Date.now()}`,
              from: before.destination,
              to: body.destination,
              source: "edit",
              at: now,
              by: { name: "Grace", email: "admin@example.com" },
            },
            ...(history.get(id) ?? []),
          ]);
      }
      return route.fulfill({ json: detail(id) });
    }
    return route.fulfill({ status: 404, json: { error: "Not found" } });
  });
  await page.route("**/api/admin/analytics/links*", (route) =>
    route.fulfill({
      json: {
        days: 30,
        byClicks: [
          {
            id: menu.id,
            key: menu.key,
            title: menu.title,
            clicks: 12,
            scans: 29,
            unique: 33,
          },
        ],
        byRevenue: [
          {
            id: menu.id,
            key: menu.key,
            title: menu.title,
            signups: 3,
            subscriptions: 1,
            orders: 2,
            revenue: [{ currency: "gbp", amount: 12_900 }],
          },
        ],
        totals: {
          clicks: 12,
          scans: 29,
          signups: 3,
          subscriptions: 1,
          orders: 2,
          revenue: [{ currency: "gbp", amount: 12_900 }],
        },
      } satisfies LinksReport,
    }),
  );
  return { writes };
}

test("an admin makes a link, sends it somewhere else and puts it back", async ({
  page,
}) => {
  const { writes } = await stub(page);
  await page.goto("/admin/links");
  const row = page.locator('[data-link-row="spring-menu"]');
  await expect(row).toContainText("Table cards, spring", { timeout: 30_000 });
  await expect(row).toContainText("29");
  await expect(row).toContainText("£129");
  await expect(page.locator('[data-link-row="deck"]')).toContainText("Broken");
  await expect(page.getByText("1 link goes somewhere broken")).toBeVisible();

  await page.getByRole("button", { name: "New link" }).first().click();
  const dialog = page.getByRole("dialog", { name: "New link" });
  await dialog.getByRole("button", { name: "Make link" }).click();
  await expect(
    dialog.getByText("Pick a page or paste an address", { exact: true }),
  ).toBeVisible();
  await dialog.getByLabel("Where it goes").click();
  await page.getByRole("option", { name: /Pricing/ }).click();
  await dialog.getByLabel("Short link").fill("Spring Sale");
  await dialog.getByRole("button", { name: "Make link" }).click();
  await expect(dialog.getByText(/lowercase letters, digits/)).toBeVisible();
  await dialog.getByLabel("Short link").fill("spring-sale");
  await dialog.getByLabel("Name").fill("Spring sale posters");
  await dialog.getByRole("button", { name: "Make link" }).click();

  await expect(page).toHaveURL(/\/admin\/links\/link_new$/);
  expect(writes[0]).toMatchObject({
    method: "POST",
    body: {
      destination: "/pricing",
      key: "spring-sale",
      title: "Spring sale posters",
    },
  });
  await expect(
    page.getByText("Changing where it goes never changes the printed code."),
  ).toBeVisible();

  await page.getByLabel("Destination", { exact: true }).click();
  await page.keyboard.type("https://example.org/menu");
  await page.getByRole("option", { name: "https://example.org/menu" }).click();
  await page.getByLabel("Source", { exact: true }).fill("flyer");
  await expect(page.locator("[data-final-url]")).toHaveText(
    "https://example.org/menu?utm_source=flyer",
  );
  await page.keyboard.press("ControlOrMeta+s");
  await expect(page.getByText("All changes saved.")).toBeVisible();
  expect(writes.at(-1)).toMatchObject({
    method: "PATCH",
    path: "/link_new",
    body: { destination: "https://example.org/menu", utm: { source: "flyer" } },
  });

  const history = page.getByRole("list", { name: "History" });
  await expect(history).toContainText("Changed to");
  await history.getByRole("button", { name: "Restore" }).click();
  await expect(page.getByLabel("Destination", { exact: true })).toContainText(
    "/pricing",
  );
  expect(writes.at(-1)?.path).toBe("/link_new/history/change_new/restore");
});

test("the QR designer refuses a design that won't scan and waits for a save to download", async ({
  page,
}) => {
  const { writes } = await stub(page);
  await page.goto(`/admin/links/${menu.id}`);
  await expect(page.locator("[data-qr-preview]")).toBeVisible({
    timeout: 30_000,
  });
  await expect(
    page.getByText("Checked: phones read this design."),
  ).toBeVisible();
  const png = page.getByRole("link", { name: "PNG 1024" });
  await expect(png).toHaveAttribute("href", /\/qr\.png\?size=1024/);

  await page.getByRole("radio", { name: "Pick one" }).click();
  await page
    .getByRole("textbox", { name: "Colour", exact: true })
    .fill("#eeeeee");
  await expect(page.getByText("Won't scan")).toBeVisible();
  await expect(page.getByText("too light")).toBeVisible();
  await expect(page.getByText("Save to download this design.")).toBeVisible();
  await expect(page.getByRole("button", { name: "PNG 1024" })).toBeDisabled();

  await page.getByRole("radio", { name: "Site's ink" }).click();
  await page.getByLabel("Frame").fill("Scan for the menu");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("All changes saved.")).toBeVisible();
  expect(writes.at(-1)).toMatchObject({
    method: "PATCH",
    body: { qr: { color: "", frame: "Scan for the menu" } },
  });
  await expect(page.getByRole("link", { name: "PNG 1024" })).toBeVisible();
});

test("a link's stats and Analytics → Links", async ({ page }) => {
  await stub(page);
  await page.goto(`/admin/links/${menu.id}/stats`);
  // The stats page and its chart load lazily; a cold dev server compiles them.
  await expect(page.getByText("instagram.com")).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText("United Kingdom")).toBeVisible();
  await page.getByRole("radio", { name: /12 months|12m/ }).click();
  await expect(page).toHaveURL(/range=12m/);

  await page.goto("/admin/analytics?view=links");
  const followed = page.getByRole("region", { name: "Most followed" });
  await expect(followed).toContainText("Table cards, spring", {
    timeout: 30_000,
  });
  await followed.getByText("Table cards, spring").click();
  await expect(page).toHaveURL(/\/admin\/links\/link_menu\/stats$/);
});

test("an admin imports links from a CSV and exports them with their numbers", async ({
  page,
}) => {
  const { writes } = await stub(page, "admin");
  await page.goto("/admin/links");
  await expect(page.locator('[data-link-row="spring-menu"]')).toBeVisible();

  await page.getByRole("button", { name: "Import links" }).click();
  const dialog = page.getByRole("dialog", { name: "Import links" });
  const template = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Template" }).click();
  expect((await template).suggestedFilename()).toBe("links-template.csv");
  await dialog
    .getByLabel("Links as CSV")
    .fill(
      [
        "Key,Destination,Title,Tags",
        "spring-flyer,/menu,Flyer,print",
        "deck,/elsewhere,Taken,",
        "bad-one,ftp://example.com,Bad,",
      ].join("\n"),
    );
  // Counted as it's typed, with the parser the server uses.
  await expect(dialog.locator("[data-import-count]")).toHaveText(
    "2 links ready, 1 row can't be used:",
  );
  await expect(dialog.getByText("Line 4: bad-one")).toBeVisible();
  await expect(
    dialog.getByText(
      "Destination: Use a page on this site (starting with /) or an https:// address, not another short link",
    ),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Import 2 links" }).click();
  // The server refuses a key another link has; the rest are made.
  await expect(dialog.getByText("1 link made. 1 row wasn't:")).toBeVisible();
  await expect(
    dialog.getByText('Key: "deck" is taken by another link'),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('[data-link-row="spring-flyer"]')).toBeVisible();
  expect(writes.filter((write) => write.path === "/import")).toHaveLength(1);

  const exported = page.waitForEvent("download");
  await page.getByRole("link", { name: /Export/ }).click();
  // Its filename comes from the server (tested in apps/server).
  expect(new URL((await exported).url()).pathname).toBe(
    "/api/admin/links/export.csv",
  );
});

test("the demo viewer sees links but can't change them", async ({ page }) => {
  const { writes } = await stub(page, "viewer");
  await page.goto("/admin/links");
  await expect(page.locator('[data-link-row="spring-menu"]')).toBeVisible();
  await expect(page.getByRole("button", { name: "New link" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Import links" })).toHaveCount(
    0,
  );
  // Links carry no one's details, so the export is the viewer's too.
  await expect(page.getByRole("link", { name: /Export/ })).toHaveAttribute(
    "href",
    "/api/admin/links/export.csv",
  );

  await page.goto(`/admin/links/${menu.id}`);
  await expect(page.getByLabel("Name")).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Schedule" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Restore" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Archive link" })).toHaveCount(
    0,
  );
  expect(writes).toEqual([]);
});

test("Share on a course makes its short link once, with its QR code", async ({
  page,
}) => {
  const { writes } = await stub(page);
  await page.goto(`/admin/courses/${course.id}`);
  await page.getByRole("button", { name: "Share" }).click({ timeout: 30_000 });
  const dialog = page.getByRole("dialog", { name: `Share ${course.title}` });
  await expect(dialog.locator("[data-share-url]")).toHaveText(
    "localhost:4404/go/pricing-for-founders",
  );
  await expect(dialog).toContainText(
    "Goes to /courses/pricing-for-founders. If the course's address changes, the link follows it.",
  );
  await expect(
    dialog.getByRole("img", { name: /QR code for/ }),
  ).toHaveAttribute("src", "/api/admin/links/link_share/qr.svg");
  await expect(dialog.getByRole("link", { name: "PNG" })).toHaveAttribute(
    "href",
    "/api/admin/links/link_share/qr.png?size=1024",
  );
  expect(writes).toEqual([
    { method: "POST", path: "/share", body: { kind: "course", id: course.id } },
  ]);
  // Opened again, it's the same link.
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Share" }).click();
  await expect(dialog.locator("[data-share-url]")).toBeVisible();
  expect(writes.filter((write) => write.path === "/share")).toHaveLength(1);
  await dialog.getByRole("link", { name: "Edit link" }).click();
  await expect(page).toHaveURL(/\/admin\/links\/link_share$/);
  await expect(page.locator("[data-link-follows]")).toContainText(
    "Follows the course Pricing for founders",
  );
});

test("a link's share card, a destination for iPhones, and a rotation that picks its winner", async ({
  page,
}) => {
  const { writes } = await stub(page);
  await page.goto(`/admin/links/${menu.id}`);
  const card = page.locator("[data-share-card]");
  // Empty fields are the page's own.
  await expect(card).toContainText("Pricing", { timeout: 30_000 });
  await expect(card).toContainText("Plans for every size of team");
  await expect(card.locator("img")).toHaveAttribute("src", "/og/pricing.png");
  await page.getByRole("textbox", { name: /^Title/ }).fill("Spring menu");
  await expect(card).toContainText("Spring menu");

  await page.getByRole("combobox", { name: /^iPhone and iPad/ }).click();
  await page.keyboard.type("https://apps.apple.com/app/id1");
  await page
    .getByRole("option", { name: "https://apps.apple.com/app/id1" })
    .click();

  await page.getByLabel("Split people between destinations").click();
  await page.getByRole("combobox", { name: "Where B goes" }).click();
  await page.getByRole("option", { name: /We launched/ }).click();
  await expect(page.getByLabel("Weight of B")).toHaveValue("50");
  await page.getByLabel("Weight of B").fill("25");
  await expect(page.getByText("33%")).toBeVisible();
  await page.getByRole("radio", { name: "Shift to the best" }).click();
  await page.keyboard.press("ControlOrMeta+s");
  await expect(page.getByText("All changes saved.")).toBeVisible();
  expect(writes.at(-1)).toMatchObject({
    method: "PATCH",
    path: `/${menu.id}`,
    body: {
      preview: { title: "Spring menu", description: "", image: "" },
      targets: {
        ios: "https://apps.apple.com/app/id1",
        android: "",
        desktop: "",
      },
      rotation: {
        on: true,
        allocation: "bandit",
        weight: 50,
        arms: [{ key: "b", destination: "/blog/launch", weight: 25 }],
      },
    },
  });

  const results = page.locator("[data-rotation-results]");
  await expect(results).toContainText("B is clearly best.");
  await results.getByRole("button", { name: "Send everyone" }).nth(1).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Send everyone" })
    .click();
  await expect(
    page.getByText("Everyone goes to /blog/launch now"),
  ).toBeVisible();
  expect(writes.at(-1)).toMatchObject({
    method: "POST",
    path: `/${menu.id}/rotation/winner`,
    body: { arm: "b" },
  });
  await expect(page.getByLabel("Destination", { exact: true })).toContainText(
    "/blog/launch",
  );
  await expect(
    page.getByLabel("Split people between destinations"),
  ).not.toBeChecked();
  await expect(page.getByRole("list", { name: "History" })).toContainText(
    "Winner took everyone:",
  );
  await expect(page.getByText("All changes saved.")).toBeVisible();
});

test("a link opens one variant of its page's test, and says when the test ended", async ({
  page,
}) => {
  // Its test ended, so it opens the page as published (PRD 149).
  const flyer = link({
    id: "link_flyer",
    key: "flyer",
    title: "Station flyers",
    destination: "/pricing",
    pin: { experimentId: "exp_old", variantKey: "b" },
    pinProblem: "ended",
  });
  const { writes } = await stub(page, "admin", [flyer]);
  await page.goto("/admin/links");
  await expect(page.locator('[data-link-row="flyer"]')).toContainText(
    "Variant ended",
    { timeout: 30_000 },
  );
  await expect(page.locator("[data-stale-pins]")).toHaveText(
    "1 link's variant test ended",
  );

  await page.goto(`/admin/links/${menu.id}`);
  const variant = page.getByRole("combobox", { name: "Variant", exact: true });
  await expect(variant).toContainText("Whatever the test shows", {
    timeout: 30_000,
  });
  await variant.click();
  await page.getByRole("option", { name: "B · Shorter headline" }).click();
  await expect(page.getByText(/left out of the test's results/)).toBeVisible();
  await page.keyboard.press("ControlOrMeta+s");
  await expect(page.getByText("All changes saved.")).toBeVisible();
  expect(writes.at(-1)).toMatchObject({
    method: "PATCH",
    path: `/${menu.id}`,
    body: { pin: { experimentId: "exp_pricing", variantKey: "b" } },
  });

  // Its stats split the test's people by variant and say which it opens.
  await page.goto(`/admin/links/${menu.id}/stats`);
  const split = page.getByRole("region", { name: "Test: Pricing headline" });
  await expect(split).toContainText("This link opens B · Shorter headline", {
    timeout: 30_000,
  });
  await expect(split.getByRole("row")).toHaveCount(3);

  // Another page drops the pin.
  await page.goto(`/admin/links/${menu.id}`);
  await expect(variant).toContainText("B · Shorter headline", {
    timeout: 30_000,
  });
  await page.getByLabel("Destination", { exact: true }).click();
  await page.getByRole("option", { name: /We launched/ }).click();
  await expect(variant).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+s");
  await expect(page.getByText("All changes saved.")).toBeVisible();
  expect(writes.at(-1)).toMatchObject({
    method: "PATCH",
    body: { destination: "/blog/launch", pin: null },
  });

  // The ended pin: said above the form, and kept as a choice until changed.
  await page.goto(`/admin/links/${flyer.id}`);
  await expect(page.getByText("It opens the page as published")).toBeVisible({
    timeout: 30_000,
  });
  await expect(variant).toContainText("Variant B of an ended test");
  await variant.click();
  await page.getByRole("option", { name: "Whatever the test shows" }).click();
  await page.keyboard.press("ControlOrMeta+s");
  await expect(page.getByText("All changes saved.")).toBeVisible();
  expect(writes.at(-1)).toMatchObject({
    method: "PATCH",
    path: `/${flyer.id}`,
    body: { pin: null },
  });

  // Nothing runs off the side, on a laptop or a phone.
  const sideways = () =>
    page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/admin/links/${menu.id}/stats`);
    await expect(split).toBeVisible({ timeout: 30_000 });
    expect(await sideways(), `stats at ${width}px`).toBeLessThanOrEqual(0);
    await page.goto(`/admin/links/${flyer.id}`);
    await expect(variant).toBeVisible({ timeout: 30_000 });
    expect(await sideways(), `editor at ${width}px`).toBeLessThanOrEqual(0);
  }
});

test("the demo viewer reads a thing's short link but can't make one", async ({
  page,
}) => {
  const { writes } = await stub(page, "viewer");
  await page.goto(`/admin/courses/${course.id}`);
  await page.getByRole("button", { name: "Share" }).click({ timeout: 30_000 });
  await expect(
    page.getByText(
      "No short link for this course yet. An admin makes one with Share.",
    ),
  ).toBeVisible();
  await page.goto(`/admin/links/${menu.id}`);
  await expect(page.getByRole("textbox", { name: /^Title/ })).toBeDisabled();
  await expect(
    page.getByLabel("Split people between destinations"),
  ).toBeDisabled();
  expect(writes).toEqual([]);
});
