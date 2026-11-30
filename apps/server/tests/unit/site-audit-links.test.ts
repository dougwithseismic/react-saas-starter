import assert from "node:assert/strict";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import {
  createLinkProbe,
  type LinkCheck,
  probeAll,
} from "../../src/modules/automations/links.js";

/** A site on this machine that answers each path its own way. */
async function site() {
  const seen: { method: string; path: string; headers: IncomingHttpHeaders }[] =
    [];
  const server = createServer((request, response) => {
    const path = request.url ?? "/";
    seen.push({ method: request.method ?? "", path, headers: request.headers });
    if (path === "/ok") return response.writeHead(200).end("A page");
    if (path === "/moved")
      return response.writeHead(301, { location: "/elsewhere" }).end();
    if (path === "/no-head")
      return request.method === "HEAD"
        ? response.writeHead(405).end()
        : response.writeHead(200).end("A page");
    if (path === "/gone") return response.writeHead(404).end();
    if (path === "/removed") return response.writeHead(410).end();
    if (path === "/broken") return response.writeHead(500).end();
    // /slow never answers.
    if (path !== "/slow") response.writeHead(200).end();
  });
  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve()),
  );
  const { port } = server.address() as AddressInfo;
  return {
    base: `http://127.0.0.1:${port}`,
    port,
    seen,
    close() {
      server.closeAllConnections();
      return new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

test("a link to another site is checked with HEAD, then GET, and answers in a few words", async () => {
  const local = await site();
  // The test site is on this machine, which the audit refuses unless told.
  const probe = createLinkProbe({ allowLocal: true }, { timeoutMs: 1000 });
  try {
    const check = (path: string) => probe(`${local.base}${path}`);
    assert.deepEqual(await check("/ok#pricing"), { status: "ok" });
    // A redirect lands somewhere: fine, and never followed.
    assert.deepEqual(await check("/moved"), { status: "ok" });
    // A server that refuses HEAD is asked with GET.
    assert.deepEqual(await check("/no-head"), { status: "ok" });
    assert.deepEqual(await check("/gone"), { status: "broken", code: 404 });
    assert.deepEqual(await check("/removed"), { status: "broken", code: 410 });
    assert.deepEqual(await check("/broken"), {
      status: "unreachable",
      reason: "the site answered 500",
    });
    assert.deepEqual(await check("/slow"), {
      status: "unreachable",
      reason: "it didn't answer within 1 second",
    });
    assert.deepEqual(
      local.seen.map((request) => `${request.method} ${request.path}`),
      [
        // One HEAD when it answers well; the fragment stays in the browser.
        "HEAD /ok",
        "HEAD /moved",
        "HEAD /no-head",
        "GET /no-head",
        "HEAD /gone",
        "GET /gone",
        "HEAD /removed",
        "GET /removed",
        "HEAD /broken",
        "GET /broken",
        // The time ran out on HEAD: no GET after it.
        "HEAD /slow",
      ],
    );
    // Nothing of the admin's or the server's goes with it.
    for (const { headers } of local.seen) {
      assert.equal(headers.cookie, undefined);
      assert.equal(headers.authorization, undefined);
      assert.equal(headers.referer, undefined);
      assert.match(headers["user-agent"] ?? "", /SiteAudit/);
    }
  } finally {
    await local.close();
  }
});

test("a link to another site that leads somewhere private is never requested", async () => {
  const local = await site();
  const refused: LinkCheck = {
    status: "unreachable",
    reason: "its address doesn't lead to a public site",
  };
  try {
    const probe = createLinkProbe();
    // This machine, a private network and a name that resolves into one.
    assert.deepEqual(await probe(`${local.base}/ok`), refused);
    assert.deepEqual(await probe("http://localhost/"), refused);
    assert.deepEqual(await probe("http://10.0.0.8/"), refused);
    assert.deepEqual(await probe("https://[::1]/"), refused);
    const intranet = createLinkProbe({
      lookup: async () => [{ address: "192.168.1.20", family: 4 }],
    });
    assert.deepEqual(await intranet("https://intranet.example.com/"), refused);
    // A name that doesn't resolve says the same, so the audit can't map
    // what the server can see.
    const nowhere = createLinkProbe({ lookup: async () => [] });
    assert.deepEqual(await nowhere("https://nowhere.example.com/"), refused);
    assert.deepEqual(local.seen, []);
  } finally {
    await local.close();
  }
});

test("a site that refuses the connection couldn't be reached", async () => {
  const local = await site();
  const address = local.base;
  await local.close();
  const probe = createLinkProbe({ allowLocal: true }, { timeoutMs: 1000 });
  assert.deepEqual(await probe(`${address}/ok`), {
    status: "unreachable",
    reason: "the site refused the connection",
  });
});

test("links are checked a few at a time, each once, until told to stop", async () => {
  let atOnce = 0;
  let most = 0;
  let started = 0;
  const urls = Array.from(
    { length: 12 },
    (_, index) => `https://site-${index}.example.com/`,
  );
  const results = await probeAll(
    urls,
    async (url) => {
      started++;
      atOnce++;
      most = Math.max(most, atOnce);
      await new Promise((resolve) => setTimeout(resolve, 5));
      atOnce--;
      if (url.includes("site-3.")) throw new Error("boom");
      return { status: "ok" };
    },
    { atOnce: 3, stop: () => started >= 8 },
  );
  assert.equal(most, 3);
  assert.equal(started, 8);
  assert.equal(results.size, 8);
  assert.deepEqual([...results.keys()], urls.slice(0, 8));
  // A probe that throws is a link that couldn't be reached.
  assert.deepEqual(results.get("https://site-3.example.com/"), {
    status: "unreachable",
    reason: "the request failed",
  });
});
