import assert from "node:assert/strict";
import test from "node:test";
import {
  type LinkDetail,
  type LinkImportResult,
  parseCsv,
  type ShortLinkList,
} from "@repo/contracts";
import { createDatabase, eq, gte, inArray, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";

const mac =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";

const writers = ["create_link", "set_link_destination"];

test("short links, part B2: CSV import and export, and the agent tools", {
  skip: !process.env.TEST_DATABASE_URL,
  timeout: 120_000,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const app = createApp(db, auth, env);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 8);
  const key = (name: string) => `${name}-${suffix}`;
  const users: string[] = [];
  const startedAt = new Date();
  let rpcId = 0;

  async function signup(name: string, role?: "admin" | "viewer") {
    const response = await auth.api.signUpEmail({
      body: {
        email: `${name}-${suffix}@example.com`,
        name,
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    const id = result.user.id as string;
    users.push(id);
    if (role) {
      await db.update(schema.user).set({ role }).where(eq(schema.user.id, id));
      await db
        .update(schema.session)
        .set({ passkeyVerifiedAt: new Date() })
        .where(eq(schema.session.userId, id));
    }
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { cookie, id };
  }
  function call(method: string, path: string, cookie?: string, body?: unknown) {
    return app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function ok<T>(response: Response, status = 200): Promise<T> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json() as Promise<T>;
  }
  const tool = (name: string, cookie: string, input: unknown = {}) =>
    call("POST", `/api/agent/tools/${name}`, cookie, { input });
  async function eventually<T>(
    read: () => Promise<T>,
    done: (value: T) => boolean,
  ) {
    for (let tries = 0; tries < 100; tries++) {
      const value = await read();
      if (done(value)) return value;
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    assert.fail("it never happened");
  }

  try {
    const admin = await signup("bulk-admin", "admin");
    const viewer = await signup("bulk-viewer", "viewer");
    const member = await signup("bulk-member");

    // A key that's taken before the file arrives.
    await ok(
      await call("POST", "/api/admin/links", admin.cookie, {
        key: key("taken"),
        destination: "/taken",
      }),
      201,
    );

    // --- Import ----------------------------------------------------------
    const file = [
      "Key,Destination,Title,Tags,UTM source,UTM campaign",
      `${key("menu")},/menu,Table cards,"print, Spring",flyer,spring`,
      `,https://example.com/launch,Launch post,social|launch,,`,
      `${key("bad")},ftp://example.com,Bad one,,,`,
      `${key("menu")},/menu-again,Twice,,,`,
      `${key("taken")},/elsewhere,Taken,,,`,
      `${key("guard")},/guard,Guarded,'-minus,,`,
    ].join("\r\n");
    for (const who of [viewer, member])
      assert.equal(
        (
          await call("POST", "/api/admin/links/import", who.cookie, {
            csv: file,
          })
        ).status,
        403,
      );
    assert.equal(
      (
        await call("POST", "/api/admin/links/import", admin.cookie, {
          csv: "Name,Notes\nA,B",
        })
      ).status,
      400,
      "a file with no Destination column",
    );
    const imported = await ok<LinkImportResult>(
      await call("POST", "/api/admin/links/import", admin.cookie, {
        csv: file,
      }),
    );
    assert.equal(imported.added, 3);
    assert.deepEqual(
      imported.refused.map((row) => [row.line, row.reason]),
      [
        [
          4,
          "Destination: Use a page on this site (starting with /) or an https:// address, not another short link",
        ],
        [5, `Line 2 has the key "${key("menu")}" already`],
        [6, `Key: "${key("taken")}" is taken by another link`],
      ],
    );
    const list = await ok<ShortLinkList>(
      await call("GET", `/api/admin/links?q=${suffix}`, admin.cookie),
    );
    const menu = list.links.find((link) => link.key === key("menu"));
    assert.ok(menu);
    assert.equal(menu.title, "Table cards");
    assert.deepEqual(menu.tags, ["print", "Spring"]);
    assert.deepEqual(menu.utm, { source: "flyer", campaign: "spring" });
    // The export's guard against formulas is undone on the way in.
    assert.deepEqual(
      list.links.find((link) => link.key === key("guard"))?.tags,
      ["-minus"],
    );
    const launch = await ok<ShortLinkList>(
      await call("GET", "/api/admin/links?tag=launch", admin.cookie),
    );
    const random = launch.links.find(
      (link) => link.destination === "https://example.com/launch",
    );
    assert.ok(random, "a blank key gets a random one");
    assert.match(random.key, /^[a-z2-9]{6}$/);
    const detail = await ok<LinkDetail>(
      await call("GET", `/api/admin/links/${menu.id}`, admin.cookie),
    );
    assert.equal(detail.history[0]?.source, "created");
    assert.equal(detail.history[0]?.to, "/menu");

    // --- Export ----------------------------------------------------------
    // A click, so the numbers have something in them.
    const click = await app.request(`/go/${key("menu")}`, {
      headers: { "user-agent": mac, [CLIENT_IP_HEADER]: "198.51.100.77" },
    });
    assert.equal(click.status, 302);
    await eventually(
      async () =>
        (
          await ok<ShortLinkList>(
            await call(
              "GET",
              `/api/admin/links?q=${key("menu")}`,
              admin.cookie,
            ),
          )
        ).links[0]?.recent.clicks ?? 0,
      (clicks) => clicks === 1,
    );
    assert.equal(
      (await call("GET", "/api/admin/links/export.csv", member.cookie)).status,
      403,
    );
    // Links carry no one's details, so the read-only viewer exports too.
    const exported = await call(
      "GET",
      "/api/admin/links/export.csv",
      viewer.cookie,
    );
    assert.equal(exported.status, 200);
    assert.match(exported.headers.get("content-type") ?? "", /^text\/csv/);
    assert.match(
      exported.headers.get("content-disposition") ?? "",
      /^attachment; filename="links-\d{4}-\d{2}-\d{2}\.csv"$/,
    );
    const csv = await exported.text();
    const { header, rows } = parseCsv(csv);
    assert.deepEqual(header, [
      "Key",
      "Destination",
      "Title",
      "Tags",
      "UTM source",
      "UTM medium",
      "UTM campaign",
      "UTM term",
      "UTM content",
      "Short link",
      "Clicks (30 days)",
      "Scans (30 days)",
      "Revenue (30 days)",
      "Clicks and scans ever",
      "Health",
      "Archived",
      "Created",
    ]);
    const row = rows.find((each) => each.cells[0] === key("menu"))?.cells;
    assert.deepEqual(row?.slice(0, 11), [
      key("menu"),
      "/menu",
      "Table cards",
      "print, Spring",
      "flyer",
      "",
      "spring",
      "",
      "",
      `${env.APP_ORIGIN}/go/${key("menu")}`,
      "1",
    ]);
    assert.equal(
      rows.find((each) => each.cells[0] === key("guard"))?.cells[3],
      "'-minus",
      "a cell a spreadsheet would run starts with '",
    );
    // The export is a template: brought back, its keys are all taken.
    const again = await ok<LinkImportResult>(
      await call("POST", "/api/admin/links/import", admin.cookie, { csv }),
    );
    assert.equal(again.added, 0);
    assert.ok(
      again.refused.some((each) =>
        each.reason.includes(`"${key("menu")}" is taken`),
      ),
    );

    // --- Agent tools -----------------------------------------------------
    assert.equal((await tool("list_links", member.cookie)).status, 403);
    const listed = await ok<{
      result: {
        links: { key: string; last30Days: { clicks: number } }[];
        counts: { live: number };
      };
    }>(await tool("list_links", viewer.cookie, { q: key("menu") }));
    assert.equal(listed.result.links[0]?.key, key("menu"));
    assert.equal(listed.result.links[0]?.last30Days.clicks, 1);
    const stats = await ok<{
      result: { link: { id: string }; totals: { clicks: number } };
    }>(
      await tool("get_link_stats", admin.cookie, {
        link: key("menu").toUpperCase(),
        range: "7d",
      }),
    );
    assert.equal(stats.result.link.id, menu.id);
    assert.equal(stats.result.totals.clicks, 1);
    assert.equal(
      (await tool("get_link_stats", admin.cookie, { link: "no-such-link" }))
        .status,
      404,
    );
    const qr = await ok<{
      result: {
        encodes: string;
        svg: string | null;
        downloads: { png: string };
      };
    }>(await tool("get_link_qr_code", viewer.cookie, { link: menu.id }));
    assert.equal(qr.result.encodes, `${env.APP_ORIGIN}/go/${key("menu")}?qr`);
    assert.match(qr.result.svg ?? "", /^<svg/);
    assert.equal(
      qr.result.downloads.png,
      `/api/admin/links/${menu.id}/qr.png?size=512`,
    );
    // Over MCP the code comes back as an image too.
    const rpc = await app.request("/api/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2025-11-25",
        origin: env.APP_ORIGIN,
        cookie: admin.cookie,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: ++rpcId,
        method: "tools/call",
        params: { name: "get_link_qr_code", arguments: { link: key("menu") } },
      }),
    });
    const reply = await ok<{
      result: { content: { type: string; mimeType?: string; data?: string }[] };
    }>(rpc);
    const image = reply.result.content.find((each) => each.type === "image");
    assert.equal(image?.mimeType, "image/png");
    assert.ok(
      Buffer.from(image?.data ?? "", "base64")
        .subarray(1, 4)
        .equals(Buffer.from("PNG")),
    );

    // The writes are off until an admin turns them on.
    assert.equal(
      (
        await tool("create_link", admin.cookie, {
          destination: "/from-an-agent",
        })
      ).status,
      404,
    );
    for (const name of writers)
      await ok(
        await call("PATCH", `/api/admin/agent-tools/${name}`, admin.cookie, {
          enabled: true,
        }),
      );
    assert.equal(
      (
        await tool("create_link", admin.cookie, {
          key: key("taken"),
          destination: "/x",
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await tool("create_link", admin.cookie, {
          destination: "/x",
          qr: { color: "#ffffff" },
        })
      ).status,
      400,
      "only the fields the tool takes",
    );
    const made = await ok<{
      result: { id: string; key: string; url: string; qrCodeEncodes: string };
    }>(
      await tool("create_link", admin.cookie, {
        key: key("agent"),
        destination: "/from-an-agent",
        title: "Agent's link",
        tags: ["agents"],
        utm: { campaign: "agents" },
      }),
    );
    assert.equal(made.result.url, `${env.APP_ORIGIN}/go/${key("agent")}`);
    assert.equal(made.result.qrCodeEncodes, `${made.result.url}?qr`);
    const swapped = await ok<{ result: { destination: string } }>(
      await tool("set_link_destination", admin.cookie, {
        link: key("agent"),
        destination: "https://example.com/next",
      }),
    );
    assert.equal(swapped.result.destination, "https://example.com/next");
    const later = new Date(Date.now() + 86_400_000).toISOString();
    const scheduled = await ok<{
      result: {
        destination: string;
        swapsWaiting: number;
        scheduled: { at: string; destination: string }[];
      };
    }>(
      await tool("set_link_destination", admin.cookie, {
        link: made.result.id,
        destination: "/tomorrow",
        at: later,
      }),
    );
    assert.equal(scheduled.result.destination, "https://example.com/next");
    assert.equal(scheduled.result.swapsWaiting, 1);
    assert.equal(scheduled.result.scheduled[0]?.destination, "/tomorrow");
    assert.equal(
      (
        await tool("set_link_destination", admin.cookie, {
          link: made.result.id,
          destination: "/yesterday",
          at: new Date(Date.now() - 60_000).toISOString(),
        })
      ).status,
      400,
    );
    const history = await ok<LinkDetail>(
      await call("GET", `/api/admin/links/${made.result.id}`, admin.cookie),
    );
    assert.deepEqual(
      history.history.map((change) => [change.source, change.to]),
      [
        ["edit", "https://example.com/next"],
        ["created", "/from-an-agent"],
      ],
    );
    assert.equal(history.history[0]?.by?.name, "bulk-admin");

    // --- The audit log ---------------------------------------------------
    const audited = await db
      .select()
      .from(schema.auditLog)
      .where(gte(schema.auditLog.createdAt, startedAt));
    const imports = audited.filter((row) => row.action === "link.imported");
    assert.equal(imports.length, 2);
    const counts = imports.map(
      (row) => row.details as { added?: number; refused?: number },
    );
    assert.ok(
      counts.some((each) => each.added === 3 && each.refused === 3),
      JSON.stringify(counts),
    );
    assert.doesNotMatch(
      JSON.stringify(counts),
      /Table cards|example\.com|menu/,
      "an import records counts, never the file",
    );
    for (const action of [
      "link.created",
      "link.updated",
      "link.swap_scheduled",
    ])
      assert.ok(
        audited.some(
          (row) =>
            row.action === action &&
            row.targetId === made.result.id &&
            row.actorId === admin.id,
        ),
        `the agent's ${action} is audited as the admin's`,
      );
  } finally {
    await db
      .delete(schema.agentToolSettings)
      .where(inArray(schema.agentToolSettings.name, writers));
    await db
      .delete(schema.shortLinks)
      .where(
        sql`${schema.shortLinks.key} like ${`%${suffix}%`} or ${schema.shortLinks.createdBy} in (${sql.join(
          users.length ? users.map((id) => sql`${id}`) : [sql`''`],
          sql`, `,
        )})`,
      );
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
