/*
 * PRD 148, part C: the short domain through the API (set, checked, live,
 * removed), links and QR codes using it once it's live, its addresses sent
 * on to /go/ and /r/ on the site, and links moved from another tool by CSV
 * and by a pasted API key. The host, the probe and the tools' APIs are
 * fakes: nothing here calls Railway, DNS or a link tool.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  type DnsRecord,
  type LinkDetail,
  type LinkImportResult,
  type LinkToolFetchResult,
  parseLinkCsv,
  recordName,
  type ShortDomainStatus,
  type ShortLinkList,
} from "@repo/contracts";
import { createDatabase, eq, gte, inArray, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import type { ShortDomainAdapters } from "../../src/modules/links/domain.js";
import { fakeLinkToolFetch } from "../fixtures/link-tools/fake-fetch.js";

test("short links, part C: the short domain and moving from another tool", {
  skip: !process.env.TEST_DATABASE_URL,
  timeout: 120_000,
}, async () => {
  const site = "http://shop.example.test:4300";
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: site,
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);

  // The host and the probe, as fakes the test steers.
  const hostCalls: string[] = [];
  const probes: { host: string; token: string }[] = [];
  let reachable = false;
  const record = (host: string): DnsRecord => ({
    type: "CNAME",
    name: recordName(host),
    host,
    value: "abc123.up.railway.app",
    state: reachable ? "ok" : "waiting",
  });
  const adapters: ShortDomainAdapters = {
    host: {
      kind: "railway",
      async add(host) {
        hostCalls.push(`add ${host}`);
        return { records: [record(host)], ref: "dom_1" };
      },
      async records(host, ref) {
        hostCalls.push(`records ${host} ${ref}`);
        return [record(host)];
      },
      async remove(host, ref) {
        hostCalls.push(`remove ${host} ${ref}`);
      },
    },
    async probe(host, token) {
      probes.push({ host, token });
      return reachable
        ? { ok: true }
        : { ok: false, reason: "It doesn't lead anywhere yet." };
    },
  };
  // The link tools' APIs, recorded; `refuse` answers 401 as for a bad key.
  let refuse = false;
  const tools = fakeLinkToolFetch();
  const refusing = fakeLinkToolFetch({ status: 401 });
  const app = createApp(
    db,
    auth,
    env,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    {
      domain: adapters,
      fetch: ((input, init) =>
        (refuse ? refusing : tools).fetch(input, init)) as typeof fetch,
    },
  );

  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 8);
  const key = (name: string) => `${name}-${suffix}`;
  const shortHost = `go-${suffix}.example.test`;
  const users: string[] = [];
  const startedAt = new Date();
  const groupId = `c148_group_${suffix}`;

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
      redirect: "manual",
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
  /** A visit to the short domain, as a browser makes it. */
  const visit = (path: string, method = "GET") =>
    app.request(`http://${shortHost}${path}`, { method, redirect: "manual" });

  try {
    await db.delete(schema.shortLinkDomains);
    const admin = await signup("domain-admin", "admin");
    const viewer = await signup("domain-viewer", "viewer");
    const member = await signup("domain-member");
    const made = await ok<LinkDetail>(
      await call("POST", "/api/admin/links", admin.cookie, {
        key: key("menu"),
        destination: "/menu",
      }),
      201,
    );
    assert.equal(made.link.url, `${site}/go/${key("menu")}`);
    // An affiliate with a code and a link of their own.
    await db
      .insert(schema.affiliateGroups)
      .values({ id: groupId, slug: `c148-${suffix}`, name: "Part C" });
    await db.insert(schema.affiliates).values({
      id: `c148_aff_${suffix}`,
      userId: member.id,
      status: "approved",
      code: `jane${suffix}`,
      pitch: "",
      groupId,
      payoutMethod: "paypal",
      payoutDetails: "",
    });
    await db.insert(schema.affiliateLinks).values({
      id: `c148_al_${suffix}`,
      affiliateId: `c148_aff_${suffix}`,
      key: key("aff"),
      destination: "/pricing",
    });

    // --- Setting it --------------------------------------------------------
    const none = await ok<ShortDomainStatus>(
      await call("GET", "/api/admin/links/domain", viewer.cookie),
    );
    assert.deepEqual(none, {
      domain: null,
      host: "railway",
      siteHost: "shop.example.test",
    });
    for (const who of [viewer, member])
      assert.equal(
        (
          await call("PUT", "/api/admin/links/domain", who.cookie, {
            host: shortHost,
          })
        ).status,
        403,
      );
    assert.equal(
      (await call("GET", "/api/admin/links/domain", member.cookie)).status,
      403,
    );
    // The site's own addresses, its API and MCP hosts: the router would take
    // them over, and removing the short domain could remove them at the host.
    for (const own of [
      "shop.example.test",
      "www.shop.example.test",
      "api.shop.example.test",
      "mcp.shop.example.test",
    ])
      assert.equal(
        (
          await call("PUT", "/api/admin/links/domain", admin.cookie, {
            host: own,
          })
        ).status,
        422,
        own,
      );
    assert.equal(
      (
        await call("PUT", "/api/admin/links/domain", admin.cookie, {
          host: "not a domain",
        })
      ).status,
      400,
    );
    assert.deepEqual(hostCalls, [], "nothing refused reaches the host");

    const waiting = await ok<ShortDomainStatus>(
      await call("PUT", "/api/admin/links/domain", admin.cookie, {
        host: `https://${shortHost.toUpperCase()}/`,
      }),
    );
    assert.equal(waiting.domain?.host, shortHost);
    assert.equal(waiting.domain?.state, "waiting");
    assert.equal(waiting.domain?.reason, "It doesn't lead anywhere yet.");
    assert.deepEqual(waiting.domain?.records, [record(shortHost)]);
    assert.ok(waiting.domain?.checkedAt);
    assert.deepEqual(hostCalls, [
      `add ${shortHost}`,
      `records ${shortHost} dom_1`,
    ]);
    // Waiting, links stay on /go/.
    const before = await ok<ShortLinkList>(
      await call("GET", `/api/admin/links?q=${key("menu")}`, admin.cookie),
    );
    assert.equal(before.shortDomain, null);
    assert.equal(before.links[0]?.url, `${site}/go/${key("menu")}`);

    // The probe answers what the check asked for: the same token.
    const probe = await visit("/.well-known/short-link-domain");
    assert.equal(probe.status, 200);
    assert.equal(await probe.text(), probes.at(-1)?.token);
    assert.equal(probes.at(-1)?.host, shortHost);

    // --- Live ----------------------------------------------------------------
    reachable = true;
    const live = await ok<ShortDomainStatus>(
      await call("POST", "/api/admin/links/domain/check", admin.cookie),
    );
    assert.equal(live.domain?.state, "live");
    assert.equal(live.domain?.reason, null);
    assert.ok(live.domain?.liveAt);
    assert.equal(live.domain?.records[0]?.state, "ok");
    const after = await ok<ShortLinkList>(
      await call("GET", `/api/admin/links?q=${key("menu")}`, viewer.cookie),
    );
    assert.equal(after.shortDomain, shortHost);
    assert.equal(after.links[0]?.url, `https://${shortHost}/${key("menu")}`);
    assert.equal(
      after.links[0]?.qrUrl,
      `https://${shortHost}/${key("menu")}?qr`,
    );
    const detail = await ok<LinkDetail>(
      await call("GET", `/api/admin/links/${made.link.id}`, viewer.cookie),
    );
    assert.equal(detail.link.url, `https://${shortHost}/${key("menu")}`);
    // Its finished address is still on the site.
    assert.match(
      detail.link.finalUrl,
      /^http:\/\/shop\.example\.test:4300\/menu/,
    );

    // --- Its addresses -------------------------------------------------------
    const opened = await visit(`/${key("menu").toUpperCase()}?qr`);
    assert.equal(opened.status, 302);
    assert.equal(
      opened.headers.get("location"),
      `${site}/go/${key("menu")}?qr`,
    );
    assert.equal(opened.headers.get("cache-control"), "no-store");
    // And the site's /go/ takes it from there, as for any visit.
    const landed = await call("GET", `/go/${key("menu")}?qr`);
    assert.equal(landed.status, 302);
    assert.match(landed.headers.get("location") ?? "", /\/menu/);
    for (const affiliate of [key("aff"), `jane${suffix}`])
      assert.equal(
        (await visit(`/${affiliate}`)).headers.get("location"),
        `${site}/r/${affiliate}`,
        affiliate,
      );
    assert.equal((await visit("/")).headers.get("location"), `${site}/`);
    assert.equal((await visit(`/nobody-${suffix}`)).status, 404);
    assert.equal((await visit(`/${key("menu")}`, "POST")).status, 404);
    // The site itself is untouched.
    assert.equal((await call("GET", "/health")).status, 200);

    // --- Moving from another tool: a CSV ------------------------------------
    const file = [
      "Title,Bitlink,Custom bitlink,Long URL,Tags",
      `Spring,https://bit.ly/${key("spring")},,http://example.com/spring,"print, spring"`,
      // Its key is taken here: it comes in with a new one.
      `Taken,https://bit.ly/${key("menu")},,/taken,`,
      `Own domain,https://bit.ly/x1,https://${shortHost}/${key("own")},/own,`,
    ].join("\r\n");
    assert.equal(parseLinkCsv(file).ok, true);
    const imported = await ok<LinkImportResult>(
      await call("POST", "/api/admin/links/import", admin.cookie, {
        csv: file,
      }),
    );
    assert.equal(imported.added, 3);
    assert.deepEqual(imported.refused, []);
    assert.equal(imported.newKeys, 1);
    const moved = await db
      .select()
      .from(schema.shortLinks)
      .where(
        inArray(schema.shortLinks.destination, [
          "https://example.com/spring",
          "/taken",
          "/own",
        ]),
      );
    const byDestination = new Map(moved.map((row) => [row.destination, row]));
    const spring = byDestination.get("https://example.com/spring");
    assert.equal(spring?.key, key("spring"));
    assert.equal(spring?.importedFrom, `bit.ly/${key("spring")}`);
    assert.deepEqual(spring?.tags, ["print", "spring"]);
    const taken = byDestination.get("/taken");
    assert.notEqual(taken?.key, key("menu"));
    assert.equal(taken?.importedFrom, `bit.ly/${key("menu")}`);
    const own = byDestination.get("/own");
    assert.equal(own?.key, key("own"));
    assert.equal(own?.importedFrom, `${shortHost}/${key("own")}`);
    // On the buyer's own domain, the old address opens the moved link.
    assert.equal(
      (await visit(`/${key("own")}`)).headers.get("location"),
      `${site}/go/${key("own")}`,
    );
    const shown = await ok<LinkDetail>(
      await call("GET", `/api/admin/links/${own?.id}`, admin.cookie),
    );
    assert.equal(shown.link.importedFrom, `${shortHost}/${key("own")}`);

    // --- Moving from another tool: a pasted key -----------------------------
    const body = { tool: "dub", apiKey: "dub-key-12345678" };
    for (const who of [viewer, member])
      assert.equal(
        (await call("POST", "/api/admin/links/import/fetch", who.cookie, body))
          .status,
        403,
      );
    const read = await ok<LinkToolFetchResult>(
      await call("POST", "/api/admin/links/import/fetch", admin.cookie, body),
    );
    assert.equal(read.tool, "dub");
    assert.equal(read.links, 2);
    assert.equal(read.more, false);
    assert.match(read.csv, /^Old short link,Destination,Title,Tags\r\n/);
    assert.match(read.csv, /https:\/\/dub\.sh\/acme-docs/);
    assert.ok(
      tools.calls.every(
        (each) => each.headers.authorization === "Bearer dub-key-12345678",
      ),
    );
    refuse = true;
    const refused = await call(
      "POST",
      "/api/admin/links/import/fetch",
      admin.cookie,
      body,
    );
    assert.equal(refused.status, 400);
    assert.match(await refused.text(), /didn't accept that key/);
    refuse = false;
    assert.equal(
      (
        await call("POST", "/api/admin/links/import/fetch", admin.cookie, {
          tool: "dub",
          apiKey: "short",
        })
      ).status,
      400,
    );

    // --- Removing it ---------------------------------------------------------
    assert.equal(
      (await call("DELETE", "/api/admin/links/domain", viewer.cookie)).status,
      403,
    );
    const removed = await ok<ShortDomainStatus>(
      await call("DELETE", "/api/admin/links/domain", admin.cookie),
    );
    assert.equal(removed.domain, null);
    assert.equal(hostCalls.at(-1), `remove ${shortHost} dom_1`);
    const back = await ok<ShortLinkList>(
      await call("GET", `/api/admin/links?q=${key("menu")}`, admin.cookie),
    );
    assert.equal(back.shortDomain, null);
    assert.equal(back.links[0]?.url, `${site}/go/${key("menu")}`);
    assert.notEqual(
      (await visit(`/${key("menu")}`)).headers.get("location"),
      `${site}/go/${key("menu")}`,
      "the old domain no longer opens links",
    );
    assert.equal(
      (await call("POST", "/api/admin/links/domain/check", admin.cookie))
        .status,
      404,
    );

    // --- The audit log -------------------------------------------------------
    const audited = await db
      .select()
      .from(schema.auditLog)
      .where(gte(schema.auditLog.createdAt, startedAt));
    const of = (action: string) =>
      audited
        .filter((row) => row.action === action && row.actorId === admin.id)
        .map((row) => row.details as Record<string, unknown>);
    assert.deepEqual(of("link.domain_set"), [
      { host: shortHost, state: "waiting" },
    ]);
    assert.deepEqual(of("link.domain_checked"), [
      { host: shortHost, state: "live" },
    ]);
    assert.deepEqual(of("link.domain_removed"), [{ host: shortHost }]);
    assert.deepEqual(of("link.import_fetched"), [
      { tool: "dub", links: 2, more: false },
    ]);
    assert.ok(
      of("link.imported").some((each) => each.newKeys === 1),
      JSON.stringify(of("link.imported")),
    );
    assert.doesNotMatch(
      JSON.stringify(audited.map((row) => row.details)),
      /dub-key-12345678/,
      "a pasted key is never recorded",
    );
  } finally {
    await db.delete(schema.shortLinkDomains);
    await db
      .delete(schema.shortLinks)
      .where(
        sql`${schema.shortLinks.key} like ${`%${suffix}%`} or ${schema.shortLinks.createdBy} in (${sql.join(
          users.length ? users.map((id) => sql`${id}`) : [sql`''`],
          sql`, `,
        )})`,
      );
    await db
      .delete(schema.affiliates)
      .where(eq(schema.affiliates.id, `c148_aff_${suffix}`));
    await db
      .delete(schema.affiliateGroups)
      .where(eq(schema.affiliateGroups.id, groupId));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
