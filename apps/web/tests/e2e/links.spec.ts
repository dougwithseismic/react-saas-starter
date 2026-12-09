import { expect, type Page, test } from "@playwright/test";
import {
  defaultQrDesign,
  type LinkDetail,
  type LinkStats,
  type LinksReport,
  type ShortLink,
} from "@repo/contracts";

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

async function stub(page: Page, role: "admin" | "viewer" = "admin") {
  const links = new Map<string, ShortLink>([
    [menu.id, menu],
    [deck.id, deck],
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
    if (path === "/destinations")
      return route.fulfill({
        json: {
          destinations: [
            { path: "/pricing", title: "Pricing", kind: "page" },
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

  await page.getByLabel("Destination").click();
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
  await expect(page.getByLabel("Destination")).toContainText("/pricing");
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

test("the demo viewer sees links but can't change them", async ({ page }) => {
  const { writes } = await stub(page, "viewer");
  await page.goto("/admin/links");
  await expect(page.locator('[data-link-row="spring-menu"]')).toBeVisible();
  await expect(page.getByRole("button", { name: "New link" })).toHaveCount(0);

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
