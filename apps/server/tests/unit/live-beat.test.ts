import assert from "node:assert/strict";
import test from "node:test";
import { OpenAPIHono } from "@hono/zod-openapi";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createPresence } from "../../src/modules/analytics/live.js";
import { analyticsRoutes } from "../../src/modules/analytics/routes.js";
import type { StoredEvent } from "../../src/modules/analytics/store.js";

// The beat and the tab count behind Admin → Live (PRD 141), without a
// database: what they take, and their own budget.
const browser =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";
const visitor = "2b7c4d1e-9f0a-4b3c-8d2e-1f6a5b4c3d2e";
const sessionId = "live-beat-session-1";

function setUp() {
  const stored: StoredEvent[] = [];
  const store = {
    enqueue(rows: StoredEvent[]) {
      stored.push(...rows);
      return Promise.resolve();
    },
  };
  const presence = createPresence();
  const app = new OpenAPIHono().route(
    "/api",
    analyticsRoutes(
      {} as never,
      store as never,
      {} as never,
      { NODE_ENV: "test", APP_ORIGIN: "http://localhost:4300" },
      {} as never,
      {} as never,
      { presence },
      { limit: 2, windowMs: 60_000 },
      { limit: 2, windowMs: 60_000 },
    ),
  );
  const post = (
    url: string,
    body: unknown,
    options: { cookie?: string; ip?: string } = {},
  ) =>
    app.request(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "user-agent": browser,
        [CLIENT_IP_HEADER]: options.ip ?? "2001:db8:1:2::1",
        ...(options.cookie ? { cookie: options.cookie } : {}),
      },
      body: JSON.stringify(body),
    });
  return { stored, presence, post };
}

test("a beat is an engagement event in the visit the browser names", async () => {
  const { stored, post } = setUp();
  const response = await post(
    "/api/events/beat",
    { sessionId, path: "/pricing?plan=pro" },
    { cookie: `exp_vid=${visitor}` },
  );
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("set-cookie"), null, "sets no cookie");
  assert.equal(stored.length, 1);
  assert.equal(stored[0]?.name, "engagement");
  assert.equal(stored[0]?.sessionId, sessionId);
  assert.equal(stored[0]?.visitorId, visitor);
  assert.equal(stored[0]?.path, "/pricing", "no query string");
});

test("a beat never makes a visitor", async () => {
  const { stored, post } = setUp();
  assert.equal(
    (await post("/api/events/beat", { sessionId, path: "/pricing" })).status,
    204,
  );
  assert.equal(stored.length, 0);
});

test("beats come on their own: the batch endpoint drops them", async () => {
  const { stored, post } = setUp();
  const response = await post(
    "/api/events",
    {
      events: [
        { name: "engagement", sessionId, path: "/pricing" },
        { name: "page_viewed", sessionId, path: "/pricing" },
      ],
    },
    { cookie: `exp_vid=${visitor}` },
  );
  assert.equal(response.status, 204);
  assert.deepEqual(
    stored.map((row) => row.name),
    ["page_viewed"],
  );
});

test("beats and tabs have their own budget, per address block", async () => {
  const { post } = setUp();
  const cookie = `exp_vid=${visitor}`;
  const beat = (ip: string) =>
    post("/api/events/beat", { sessionId, path: "/pricing" }, { cookie, ip });
  // Two addresses in one /64 share the block's budget.
  assert.equal((await beat("2001:db8:1:2::1")).status, 204);
  assert.equal((await beat("2001:db8:1:2::2")).status, 204);
  assert.equal((await beat("2001:db8:1:2::3")).status, 429);
  // Another block has its own.
  assert.equal((await beat("2001:db8:9:9::1")).status, 204);
  // And the events still go: beats didn't spend their budget.
  const events = { events: [{ name: "page_viewed", sessionId, path: "/" }] };
  assert.equal(
    (await post("/api/events", events, { cookie, ip: "2001:db8:1:2::1" }))
      .status,
    204,
  );
  // Tabs have a budget of their own too.
  const tab = crypto.randomUUID();
  assert.equal(
    (await post("/api/presence", { tab }, { ip: "2001:db8:1:2::1" })).status,
    204,
  );
});
