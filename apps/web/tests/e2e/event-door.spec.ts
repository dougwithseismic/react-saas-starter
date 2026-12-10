import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, type Route, test } from "@playwright/test";
import type {
  DoorSale,
  DoorScans,
  DoorState,
  DoorTicket,
} from "@repo/contracts";
import { cancelledApiFetch } from "./page-errors";

// The door page (PRD 147, part C1), against a stubbed API. Door staff open
// the event's staff link on a phone, give their name, scan a ticket's QR
// code (a stand-in camera and barcode reader hand the page the code), find
// someone by name, go on letting people in with the connection down and
// see the scans sent once it's back (one let in first by another phone
// comes back as a notice), and sell tickets at the door. The demo login
// reads the page masked and can't let anyone in; a closed link says so.
// Admitting once, the signed link, the paid order and the masking are
// tested against a database in apps/server.

const hour = 3_600_000;
const now = Date.now();
const at = (offset: number) => new Date(now + offset).toISOString();
const sha = (text: string) => createHash("sha256").update(text).digest("hex");

const eventId = "evt_supper";
const link = `${eventId}.1.door-signature`;
const annToken = "t_ann.ann-signature";

const ticket = (change: Partial<DoorTicket>): DoorTicket => ({
  id: "t_x",
  name: "Someone",
  tier: "Standard",
  code: "AAAA-0000",
  qr: "",
  status: "valid",
  checkedInAt: null,
  checkedInBy: null,
  checkInKey: null,
  ...change,
});

const tickets = [
  ticket({
    id: "t_ann",
    name: "Ann Archer",
    tier: "Early bird",
    code: "K7QX-29PD",
    qr: sha(annToken),
  }),
  ticket({ id: "t_bo", name: "Bo Baker", code: "M3RT-88KD", qr: sha("bo") }),
  ticket({
    id: "t_cy",
    name: "Cy Cooper",
    code: "Z9WP-41LA",
    qr: sha("cy"),
    checkedInAt: at(-20 * 60_000),
    checkedInBy: "Kim",
    checkInKey: "scan-kim-0001",
  }),
  ticket({ id: "t_di", name: "Di Dunn", code: "Q2HS-73NB", qr: sha("di") }),
];

const doorState = (change: Partial<DoorState> = {}): DoorState => ({
  event: {
    id: eventId,
    title: "Founders' supper",
    startsAt: at(-hour / 2),
    endsAt: at(2 * hour),
    timeZone: "Europe/London",
    status: "live",
  },
  access: "staff",
  sells: true,
  currency: "GBP",
  tiers: [
    {
      id: "tier_early",
      name: "Early bird",
      price: 0,
      payWhatYouWant: false,
      left: 0,
    },
    {
      id: "tier_standard",
      name: "Standard",
      price: 1500,
      payWhatYouWant: false,
      left: 12,
    },
  ],
  counts: { admitted: 1, total: tickets.length },
  tickets,
  full: true,
  at: new Date(now).toISOString(),
  ...change,
});

/**
 * A stand-in camera: a canvas's stream for the video, and a barcode reader
 * that reads whatever `window.__qr` holds once.
 */
async function fakeCamera(page: Page) {
  await page.addInitScript(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 320;
    const context = canvas.getContext("2d");
    setInterval(() => {
      if (!context) return;
      context.fillStyle = `hsl(${Date.now() % 360} 40% 40%)`;
      context.fillRect(0, 0, 320, 320);
    }, 50);
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: async () => canvas.captureStream(20),
      },
    });
    const state = window as unknown as { __qr?: string | null };
    (window as unknown as { BarcodeDetector: unknown }).BarcodeDetector =
      class {
        static async getSupportedFormats() {
          return ["qr_code"];
        }
        async detect() {
          const value = state.__qr;
          state.__qr = null;
          return value ? [{ rawValue: value }] : [];
        }
      };
  });
}

const scan = (page: Page, text: string) =>
  page.evaluate((value) => {
    (window as unknown as { __qr: string }).__qr = value;
  }, text);

type ScansInput = {
  scans: { key: string; ticketId: string; kind: string; of?: string }[];
  by?: string;
};
type Stub = {
  down: boolean;
  /** The link's been turned off: every call says so. */
  closed: boolean;
  scans: ScansInput[];
  sales: Record<string, unknown>[];
  /** What the server says to a scan; by default, what it asked for. */
  result: (scan: ScansInput["scans"][number]) => {
    result: DoorScans["results"][number]["result"];
    checkedInAt?: string;
    checkedInBy?: string;
  } | null;
};

async function stubDoor(
  page: Page,
  { id = link, state = doorState() }: { id?: string; state?: DoorState } = {},
) {
  // The server's tickets, changed by scans and sales.
  const held = state.tickets.map((each) => ({ ...each }));
  const counts = () => ({
    admitted: held.filter((each) => each.checkedInAt).length,
    total: held.length,
  });
  const stub: Stub = {
    down: false,
    closed: false,
    scans: [],
    sales: [],
    result: () => null,
  };
  await page
    .context()
    .route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  const door = `/api/door/${encodeURIComponent(id)}`;
  await page.route(
    (url) => url.pathname === door,
    (route: Route) => {
      if (stub.down) return route.abort("internetdisconnected");
      if (stub.closed)
        return route.fulfill({
          status: 404,
          json: {
            error: {
              code: "not_found",
              message: "That door link isn't open any more.",
            },
          },
        });
      const since = new URL(route.request().url()).searchParams.get("since");
      return route.fulfill({
        json: {
          ...state,
          counts: counts(),
          tickets: since ? [] : held,
          full: !since,
          at: new Date().toISOString(),
        } satisfies DoorState,
      });
    },
  );
  await page.route(
    (url) => url.pathname === `${door}/scans`,
    (route: Route) => {
      if (stub.down) return route.abort("internetdisconnected");
      const input = route.request().postDataJSON() as ScansInput;
      stub.scans.push(input);
      // As the server does: admitted once, and an undo takes back only
      // the check-in it names.
      const results = input.scans.map((each) => {
        const found = held.find((one) => one.id === each.ticketId);
        const forced = stub.result(each);
        let result: DoorScans["results"][number]["result"] = "unknown";
        if (found && forced?.result === "already") {
          found.checkedInAt = forced.checkedInAt ?? at(0);
          found.checkedInBy = forced.checkedInBy ?? null;
          found.checkInKey = "scan-other-phone";
          result = "already";
        } else if (found && each.kind === "undo") {
          result =
            found.checkInKey === each.of || !found.checkedInAt
              ? "undone"
              : "already";
          if (found.checkInKey === each.of) {
            found.checkedInAt = null;
            found.checkedInBy = null;
            found.checkInKey = null;
          }
        } else if (found) {
          if (!found.checkedInAt) {
            found.checkedInAt = new Date().toISOString();
            found.checkedInBy = input.by ?? "Door staff";
            found.checkInKey = each.key;
          }
          result = found.checkInKey === each.key ? "admitted" : "already";
        }
        return {
          key: each.key,
          ticketId: each.ticketId,
          result,
          checkedInAt: found?.checkedInAt ?? null,
          checkedInBy: found?.checkedInBy ?? null,
          checkInKey: found?.checkInKey ?? null,
        } satisfies DoorScans["results"][number];
      });
      return route.fulfill({
        json: { results, counts: counts() } satisfies DoorScans,
      });
    },
  );
  await page.route(
    (url) => url.pathname === `${door}/sales`,
    (route: Route) => {
      if (stub.down) return route.abort("internetdisconnected");
      const input = route.request().postDataJSON() as Record<string, unknown>;
      stub.sales.push(input);
      const sold = Array.from({ length: Number(input.quantity) }, (_, n) =>
        ticket({
          id: `t_sold_${n}`,
          name: String(input.name),
          code: `S0LD-000${n}`,
          qr: sha(`sold-${n}`),
          checkedInAt: new Date().toISOString(),
          checkedInBy: String(input.by ?? "Door staff"),
          checkInKey: `sale-${n}`,
        }),
      );
      held.push(...sold);
      return route.fulfill({
        json: {
          orderId: String(input.id),
          number: 1042,
          total: 1500 * Number(input.quantity),
          currency: "GBP",
          tickets: sold,
          counts: counts(),
        } satisfies DoorSale,
      });
    },
  );
  return stub;
}

const errorsOf = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  errorsOf.set(page, errors);
  page.on("pageerror", (error) => {
    if (!cancelledApiFetch(page, error.message)) errors.push(error.message);
  });
});
test.afterEach(async ({ page }) => {
  expect(errorsOf.get(page) ?? []).toEqual([]);
});

const overflowsSideways = (page: Page) =>
  page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );

/** With SHOTS_DIR set: the page on a phone, named. */
async function shot(page: Page, name: string) {
  const dir = process.env.SHOTS_DIR;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(dir, `${name}.png`), fullPage: true });
}

test.use({ viewport: { width: 390, height: 844 } });

test("door staff scan a ticket, find someone by name, keep going offline and sell at the door", async ({
  page,
}) => {
  await fakeCamera(page);
  const stub = await stubDoor(page);
  await page.goto(`/door/${encodeURIComponent(link)}`);

  // Their name goes on everyone they let in, and stays on the phone.
  await expect(
    page.getByRole("heading", { name: "Who's on the door?" }),
  ).toBeVisible();
  await page.getByLabel("Your name").fill("Sam");
  await page.getByRole("button", { name: "Open the door" }).click();
  await expect(
    page.getByRole("heading", { name: "Founders' supper" }),
  ).toBeVisible();
  await expect(page.getByTestId("door-admitted")).toHaveText("1");
  await expect(page.getByText("of 4 in")).toBeVisible();
  await expect(page.getByText("Live", { exact: true })).toBeVisible();

  // A ticket's QR code: its page's address. Let in, sent with Sam's name.
  await page.getByRole("button", { name: "Start the camera" }).click();
  await expect(
    page.getByRole("button", { name: "Stop the camera" }),
  ).toBeVisible();
  await scan(
    page,
    `https://example.com/tickets/${encodeURIComponent(annToken)}`,
  );
  const result = page.locator("output[data-result]");
  await expect(result).toHaveAttribute("data-result", "admitted");
  await expect(result).toContainText("Let them in");
  await expect(result).toContainText("Ann Archer · Early bird");
  await expect(page.getByTestId("door-admitted")).toHaveText("2");
  await expect.poll(() => stub.scans.length).toBe(1);
  expect(stub.scans[0]).toEqual({
    scans: [expect.objectContaining({ ticketId: "t_ann", kind: "admit" })],
    by: "Sam",
  });
  await shot(page, "door-scan-phone");

  // The same ticket again: already in, by whom.
  await page.waitForTimeout(3_100);
  await scan(
    page,
    `https://example.com/tickets/${encodeURIComponent(annToken)}`,
  );
  await expect(result).toHaveAttribute("data-result", "already");
  await expect(result).toContainText(/In at \d\d:\d\d by Sam/);
  // A code that isn't a ticket's.
  await page.waitForTimeout(100);
  await scan(page, "https://example.com/events/somewhere");
  await expect(result).toHaveAttribute("data-result", "unknown");
  await expect(result).toContainText("That QR code isn't a ticket.");
  await page.getByRole("button", { name: "Stop the camera" }).click();

  // A door code typed in.
  await page.getByLabel("Or type the door code").fill("z9wp 41la");
  await page.getByRole("button", { name: "Check" }).click();
  await expect(result).toHaveAttribute("data-result", "already");
  await expect(result).toContainText("Cy Cooper");
  await expect(result).toContainText("by Kim");

  // Found by name, let in, and taken back.
  await page.getByRole("radio", { name: "Find" }).click();
  await expect(page).toHaveURL(/tab=find/);
  await page.getByLabel("Find by name or door code").fill("bo bak");
  const bo = page.getByRole("listitem").filter({ hasText: "Bo Baker" });
  await bo.getByRole("button", { name: "Let in" }).click();
  await expect(result).toContainText("Bo Baker · Standard");
  await expect(page.getByTestId("door-admitted")).toHaveText("3");
  await bo.getByRole("button", { name: /Take back/ }).click();
  await expect(result).toHaveAttribute("data-result", "undone");
  await expect(page.getByTestId("door-admitted")).toHaveText("2");
  await expect.poll(() => stub.scans.length).toBe(3);
  // The undo names Bo's check-in, so it can't take back a later one.
  expect(stub.scans[2]?.scans[0]).toMatchObject({
    ticketId: "t_bo",
    kind: "undo",
    of: stub.scans[1]?.scans[0]?.key,
  });

  // The connection drops: still let in from the phone's list, kept.
  stub.down = true;
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await page.getByRole("button", { name: /Read every ticket again/ }).click();
  await expect(page.getByText(/^Offline/)).toBeVisible();
  await page.getByLabel("Find by name or door code").fill("di");
  await page
    .getByRole("listitem")
    .filter({ hasText: "Di Dunn" })
    .getByRole("button", { name: "Let in" })
    .click();
  await expect(result).toHaveAttribute("data-result", "admitted");
  await expect(page.getByText("Offline · 1 to send")).toBeVisible();
  await expect(page.getByTestId("door-admitted")).toHaveText("3");
  // A reload keeps it: the list and the scan are on the phone.
  await page.reload();
  await expect(page.getByText("Offline · 1 to send")).toBeVisible();
  await expect(page.getByTestId("door-admitted")).toHaveText("3");
  await shot(page, "door-offline-phone");

  // Back: sent. Another phone had let Di in first, so it says so.
  stub.result = (each) =>
    each.ticketId === "t_di"
      ? { result: "already", checkedInAt: at(-5 * 60_000), checkedInBy: "Kim" }
      : null;
  stub.down = false;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.getByText("Live", { exact: true })).toBeVisible();
  await expect(
    page.getByText(/Di Dunn: already let in at \d\d:\d\d by Kim/),
  ).toBeVisible();
  expect(stub.scans.at(-1)).toEqual({
    scans: [expect.objectContaining({ ticketId: "t_di", kind: "admit" })],
    by: "Sam",
  });

  // A sale at the door: two Standard, cash, let in now.
  await page.getByRole("radio", { name: "Sell" }).click();
  await expect(page.getByRole("button", { name: "Sold out" })).toBeDisabled();
  await page.getByRole("radio", { name: /Standard/ }).check();
  await page.getByRole("button", { name: "One more" }).click();
  await page.getByLabel("Name on the tickets").fill("Eve Evans");
  expect(await overflowsSideways(page)).toBe(false);
  await shot(page, "door-sell-phone");
  await page.getByRole("button", { name: "Record £30.00 cash sale" }).click();
  await expect(result).toHaveAttribute("data-result", "sold");
  await expect(result).toContainText("Sold 2 × Standard");
  await expect(result).toContainText("£30.00 in cash · order #1042 · let in");
  await expect(page.getByTestId("door-admitted")).toHaveText("5");
  await expect(page.getByText("of 6 in")).toBeVisible();
  expect(stub.sales).toEqual([
    {
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      tierId: "tier_standard",
      quantity: 2,
      name: "Eve Evans",
      email: "",
      payment: "cash",
      admit: true,
      by: "Sam",
    },
  ]);
  await expect(page.getByLabel("Name on the tickets")).toHaveValue("");

  // The organiser turns the link off: the copy on the phone stops too.
  stub.closed = true;
  await page.getByRole("button", { name: /Read every ticket again/ }).click();
  await expect(
    page.getByRole("heading", { name: "This door link is closed" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Let in" })).toHaveCount(0);
});

test("the demo reads the door masked and can't let anyone in; a closed link says so", async ({
  page,
}) => {
  await fakeCamera(page);
  const masked = doorState({
    access: "viewer",
    tickets: tickets.map((each) => ({
      ...each,
      name: each.name
        .split(" ")
        .map((part) => `${part[0]}.`)
        .join(" "),
      code: "····-····",
      qr: "",
      checkedInBy: null,
    })),
  });
  await stubDoor(page, { id: eventId, state: masked });
  await page.goto(`/door/${eventId}`);
  await expect(
    page.getByText(/The demo shows the door read-only/),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Start the camera" }),
  ).toBeDisabled();
  await expect(page.getByLabel("Or type the door code")).toBeDisabled();
  await page.getByRole("radio", { name: "Find" }).click();
  await page.getByLabel("Find by name or door code").fill("a. a.");
  await expect(
    page
      .getByRole("listitem")
      .filter({ hasText: "A. A." })
      .getByRole("button", { name: "Let in" }),
  ).toBeDisabled();
  await page.getByRole("radio", { name: "Sell" }).click();
  await page.getByRole("radio", { name: /Standard/ }).check();
  await expect(page.getByRole("button", { name: /Record/ })).toBeDisabled();

  // A link that's been replaced or turned off.
  const closed = `${eventId}.1.old-signature`;
  await page.route(
    (url) => url.pathname === `/api/door/${encodeURIComponent(closed)}`,
    (route) =>
      route.fulfill({
        status: 404,
        json: {
          error: {
            code: "not_found",
            message:
              "That door link isn't open any more. Ask the organiser for the new one.",
          },
        },
      }),
  );
  await page.goto(`/door/${encodeURIComponent(closed)}`);
  await expect(
    page.getByRole("heading", { name: "This door link is closed" }),
  ).toBeVisible();
  await expect(
    page.getByText("Ask the organiser for the new one."),
  ).toBeVisible();
});
