/*
 * PRD 148, part C, without a database: the short domain's host rules, its
 * adapters (Railway's API and DNS answered by fakes), the request router,
 * QR codes on the short domain, and the switching kit's CSV and API reads
 * from recorded fixtures. Nothing here reaches Railway, DNS or a link tool.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  defaultQrDesign,
  linkMoveSummary,
  linkMoveText,
  linkOrigin,
  parseCsv,
  parseLinkCsv,
  qrContent,
  recordName,
  sharedDomainOwner,
  shortDomainHostSchema,
  shortDomainProbePath,
  shortLinkUrl,
} from "@repo/contracts";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { createQrCodes } from "../../src/modules/links/codes.js";
import {
  manualDomainHost,
  probeToken,
  railwayDomainHost,
  railwayRecords,
  shortDomainRouter,
} from "../../src/modules/links/domain.js";
import { readBack } from "../../src/modules/links/qr.js";
import { createLinkSwitch } from "../../src/modules/links/switch.js";
import { fakeLinkToolFetch } from "../fixtures/link-tools/fake-fetch.js";

const fixture = (name: string) =>
  readFileSync(
    new URL(`../fixtures/link-tools/${name}`, import.meta.url),
    "utf8",
  );

test("a short domain's host is read the way people type it", () => {
  const host = (value: string) => shortDomainHostSchema.safeParse(value);
  assert.equal(host("Go.Example.com").data, "go.example.com");
  assert.equal(host("https://go.example.com/menu?x=1").data, "go.example.com");
  assert.equal(host(" go.example.com. ").data, "go.example.com");
  for (const refused of [
    "example",
    "localhost",
    "go example.com",
    "",
    "-a.com",
  ])
    assert.equal(host(refused).success, false, refused);
  assert.equal(recordName("go.example.com"), "go");
  assert.equal(recordName("links.shop.example.com"), "links.shop");
  assert.equal(recordName("go.example.co.uk"), "go");
  assert.equal(recordName("example.com"), "@");
  // Links and codes use it once it's live; /go/ on the site without one.
  assert.equal(
    shortLinkUrl("https://example.com", "menu", "go.example.com"),
    "https://go.example.com/menu",
  );
  assert.equal(
    qrContent("https://example.com", "menu", "go.example.com"),
    "https://go.example.com/menu?qr",
  );
  assert.equal(
    shortLinkUrl("https://example.com", "menu", null),
    "https://example.com/go/menu",
  );
});

test("the short domain's adapters: by hand, and Railway's API", async () => {
  // By hand: a CNAME to the site, found once DNS answers with it.
  let answer: string[] = [];
  const manual = manualDomainHost("shop.example", async () => answer);
  const added = await manual.add("go.shop.example");
  assert.deepEqual(added.records, [
    {
      type: "CNAME",
      name: "go",
      host: "go.shop.example",
      value: "shop.example",
      state: "unknown",
    },
  ]);
  answer = ["Shop.Example."];
  assert.equal((await manual.records("go.shop.example", null))[0]?.state, "ok");

  // Railway: its records in Admin → Links' shape.
  assert.deepEqual(
    railwayRecords("go.shop.example", {
      id: "d1",
      domain: "go.shop.example",
      status: {
        dnsRecords: [
          {
            hostlabel: "go",
            fqdn: "go.shop.example",
            recordType: "DNS_RECORD_TYPE_CNAME",
            requiredValue: "abc123.up.railway.app",
            status: "DNS_RECORD_STATUS_REQUIRES_UPDATE",
          },
          {
            hostlabel: "_railway-verify.go",
            fqdn: "_railway-verify.go.shop.example",
            recordType: "DNS_RECORD_TYPE_TXT",
            requiredValue: "railway-verify=xyz",
            status: "DNS_RECORD_STATUS_PROPAGATED",
          },
          { recordType: "DNS_RECORD_TYPE_MX", requiredValue: "ignored" },
        ],
      },
    }),
    [
      {
        type: "CNAME",
        name: "go",
        host: "go.shop.example",
        value: "abc123.up.railway.app",
        state: "waiting",
      },
      {
        type: "TXT",
        name: "_railway-verify.go",
        host: "_railway-verify.go.shop.example",
        value: "railway-verify=xyz",
        state: "ok",
      },
    ],
  );

  // Its API, answered by a fake: the domain is looked for, then added.
  const sent: { query: string; variables: Record<string, unknown> }[] = [];
  const domain = {
    id: "dom_1",
    domain: "go.shop.example",
    status: {
      dnsRecords: [
        {
          hostlabel: "go",
          fqdn: "go.shop.example",
          recordType: "DNS_RECORD_TYPE_CNAME",
          requiredValue: "abc123.up.railway.app",
          status: "DNS_RECORD_STATUS_REQUIRES_UPDATE",
        },
      ],
    },
  };
  let listed: (typeof domain)[] = [];
  const railway = railwayDomainHost({
    token: "railway-token",
    projectId: "p",
    environmentId: "e",
    serviceId: "s",
    fetch: (async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      sent.push(body);
      assert.equal(
        new Headers(init.headers).get("authorization"),
        "Bearer railway-token",
      );
      if (body.query.startsWith("query"))
        return Response.json({
          data: { domains: { customDomains: listed } },
        });
      if (body.query.includes("customDomainCreate")) {
        listed = [domain];
        return Response.json({ data: { customDomainCreate: domain } });
      }
      return Response.json({ data: { customDomainDelete: true } });
    }) as typeof fetch,
  });
  const made = await railway.add("go.shop.example");
  assert.equal(made.ref, "dom_1");
  assert.equal(made.records[0]?.value, "abc123.up.railway.app");
  assert.deepEqual(sent.at(-1)?.variables, {
    input: {
      domain: "go.shop.example",
      projectId: "p",
      environmentId: "e",
      serviceId: "s",
    },
  });
  // Already there (by hand, or a host the site uses): its records, but no
  // id kept, so removing the short domain can never delete it.
  const again = await railway.add("go.shop.example");
  assert.equal(again.ref, null);
  const before = sent.length;
  await railway.remove("go.shop.example", null);
  assert.equal(sent.length, before);
  assert.equal(sent.filter((each) => each.query.includes("Create")).length, 1);
  await railway.remove("go.shop.example", "dom_1");
  assert.deepEqual(sent.at(-1)?.variables, { id: "dom_1" });

  // A refused token reads as something to fix.
  const refused = railwayDomainHost({
    token: "bad",
    projectId: "p",
    environmentId: "e",
    serviceId: "s",
    fetch: (async () =>
      Response.json(
        { errors: [{ message: "Not Authorized" }] },
        {
          status: 401,
        },
      )) as typeof fetch,
  });
  await assert.rejects(refused.add("go.shop.example"), /RAILWAY_API_TOKEN/);
});

test("on the short domain, /<key> goes on to the link on the site", async () => {
  const origin = "https://shop.example";
  const kinds: Record<string, "link" | "affiliate"> = {
    menu: "link",
    jane10: "affiliate",
  };
  let live: string | null = "go.shop.example";
  const app = new Hono();
  app.use(
    "*",
    shortDomainRouter(
      {
        live: async () => live,
        token: (host) => probeToken("secret", host),
        keyKind: async (key) => kinds[key] ?? null,
      },
      origin,
    ),
  );
  app.get("*", (c) => c.text("the site"));
  const get = (url: string, method = "GET") =>
    app.request(url, { method, redirect: "manual" });

  const menu = await get("https://go.shop.example/Menu?qr");
  assert.equal(menu.status, 302);
  assert.equal(menu.headers.get("location"), `${origin}/go/menu?qr`);
  assert.equal(menu.headers.get("cache-control"), "no-store");
  assert.equal(menu.headers.get("x-render"), "on");
  assert.equal(
    menu.headers.get("referrer-policy"),
    "no-referrer-when-downgrade",
  );
  assert.equal(
    (await get("https://go.shop.example/go/menu/")).headers.get("location"),
    `${origin}/go/menu`,
  );
  // An affiliate's key keeps /r/'s attribution and cookie, on the site.
  assert.equal(
    (await get("https://go.shop.example/jane10?utm_source=x")).headers.get(
      "location",
    ),
    `${origin}/r/jane10?utm_source=x`,
  );
  assert.equal(
    (await get("https://go.shop.example/")).headers.get("location"),
    `${origin}/`,
  );
  const missing = await get("https://go.shop.example/nobody");
  assert.equal(missing.status, 404);
  assert.match(await missing.text(), /doesn't go anywhere/);
  assert.equal((await get("https://go.shop.example/a/b")).status, 404);
  assert.equal((await get("https://go.shop.example/%E0%A4%A")).status, 404);
  assert.equal((await get("https://go.shop.example/menu", "POST")).status, 404);

  // The probe answers on any host but the site's, and proves nothing else.
  const probe = await get(`https://go.shop.example${shortDomainProbePath}`);
  assert.equal(await probe.text(), probeToken("secret", "go.shop.example"));
  assert.notEqual(
    probeToken("secret", "go.shop.example"),
    probeToken("other", "go.shop.example"),
  );
  live = null;
  assert.equal(
    await (
      await get(`https://links.shop.example${shortDomainProbePath}`)
    ).text(),
    probeToken("secret", "links.shop.example"),
  );
  // The site's own host (and www) and other hosts go on as before.
  assert.equal(
    await (await get("https://shop.example/menu")).text(),
    "the site",
  );
  assert.equal(
    await (await get("https://www.shop.example/menu")).text(),
    "the site",
  );
  assert.equal(
    await (await get("https://go.shop.example/menu")).text(),
    "the site",
  );
});

test("QR codes encode the short domain once it's live", async () => {
  let live: string | null = null;
  const codes = createQrCodes(
    "https://shop.example",
    {
      brand: async () => ({ ink: "#141b33", mark: "" }),
      image: async () => null,
    },
    async () => live,
  );
  const design = defaultQrDesign;
  assert.equal(
    await readBack((await codes.draw("menu", design)).drawn),
    "https://shop.example/go/menu?qr",
  );
  assert.equal(await codes.url("menu"), "https://shop.example/go/menu");
  live = "go.shop.example";
  assert.equal(
    await readBack((await codes.draw("menu", design)).drawn),
    "https://go.shop.example/menu?qr",
  );
  assert.equal(await codes.url("menu"), "https://go.shop.example/menu");
});

test("each tool's CSV export imports, saying which old links can keep working", () => {
  const bitly = parseLinkCsv(fixture("bitly-export.csv"));
  assert.ok(bitly.ok);
  assert.deepEqual(
    bitly.rows.map((row) => [row.input.key, row.input.destination]),
    [
      ["3abcdef", "https://acme-shop.example/spring?ref=print"],
      // A custom back-half on a branded domain is the old address.
      ["menu", "https://acme-shop.example/menu"],
      ["launch24", "https://acme-shop.example/launch"],
    ],
  );
  assert.deepEqual(bitly.rows[0]?.input.tags, ["print", "spring"]);
  assert.equal(
    bitly.rows[1]?.move?.origin.address,
    "go.acme-shop.example/Menu",
  );
  assert.equal(bitly.refused.length, 1, "the row without a destination");
  const moves = linkMoveSummary(bitly.rows.flatMap((row) => row.move ?? []));
  assert.deepEqual(
    moves.domains.map((each) => [each.domain, each.links, each.sharedBy]),
    [
      ["bit.ly", 2, "Bitly"],
      ["go.acme-shop.example", 1, null],
    ],
  );
  assert.equal(moves.upgraded, 1);
  const [shared, own] = moves.domains;
  assert.ok(shared && own);
  assert.match(linkMoveText(shared, null), /can't keep working after the move/);
  assert.match(
    linkMoveText(own, null),
    /can keep working: make go\.acme-shop\.example your short domain/,
  );
  assert.match(
    linkMoveText(own, "go.acme-shop.example"),
    /1 link on go\.acme-shop\.example keeps working: it.s your short domain/,
  );

  const rebrandly = parseLinkCsv(fixture("rebrandly-export.csv"));
  assert.ok(rebrandly.ok);
  assert.deepEqual(
    rebrandly.rows.map((row) => [row.input.key, row.input.tags]),
    [
      ["summer", ["social"]],
      ["faq", ["help", "support"]],
    ],
  );
  assert.equal(sharedDomainOwner("rebrand.ly"), "Rebrandly");

  const shortio = parseLinkCsv(fixture("shortio-export.csv"));
  assert.ok(shortio.ok);
  assert.deepEqual(
    shortio.rows.map((row) => [row.input.key, row.move?.origin.domain]),
    [
      ["gift", "short.gy"],
      ["team", "go.acme-shop.example"],
    ],
  );

  const dub = parseLinkCsv(fixture("dub-export.csv"));
  assert.ok(dub.ok);
  assert.deepEqual(
    linkMoveSummary(dub.rows.flatMap((row) => row.move ?? [])).domains.map(
      (each) => [each.domain, each.sharedBy],
    ),
    [
      ["acme.link", null],
      ["dub.sh", "Dub"],
    ],
  );
  // A key used twice in one file comes in once; the other gets a new one.
  const twice = parseLinkCsv(
    "Short link,Destination URL\nhttps://dub.sh/abc1,/x\nhttps://acme.link/ABC1,/y\n",
  );
  assert.ok(twice.ok);
  assert.deepEqual(
    twice.rows.map((row) => [row.input.key, row.move?.keyKept]),
    [
      ["abc1", true],
      ["", false],
    ],
  );
  assert.equal(linkOrigin("not a link"), null);
  // A file of this site's own columns is read as before: no moves.
  const own_ = parseLinkCsv("Key,Destination\nmenu,/menu\n");
  assert.ok(own_.ok);
  assert.equal(own_.rows[0]?.move, null);
});

test("each tool's API is read into the import's CSV with a pasted key", async () => {
  for (const [tool, expected] of [
    [
      "bitly",
      [
        ["3abcdef", "https://acme-shop.example/spring?ref=print"],
        ["menu", "https://acme-shop.example/menu"],
        ["launch24", "https://acme-shop.example/launch"],
      ],
    ],
    [
      "rebrandly",
      [
        ["summer", "https://acme-shop.example/summer"],
        ["faq", "https://acme-shop.example/help"],
      ],
    ],
    [
      "shortio",
      [
        ["gift", "https://acme-shop.example/gift"],
        ["team", "https://acme-shop.example/team"],
      ],
    ],
    [
      "dub",
      [
        ["acme-docs", "https://acme-shop.example/docs"],
        ["pricing", "https://acme-shop.example/pricing"],
      ],
    ],
  ] as const) {
    const { fetch, calls } = fakeLinkToolFetch();
    const read = await createLinkSwitch({ fetch }).read(tool, "key-12345678");
    assert.equal(read.links, expected.length, tool);
    assert.equal(read.more, false);
    const parsed = parseLinkCsv(read.csv);
    assert.ok(parsed.ok, tool);
    assert.deepEqual(
      parsed.rows.map((row) => [row.input.key, row.input.destination]),
      expected,
      tool,
    );
    assert.ok(
      parsed.rows.every((row) => row.move),
      tool,
    );
    // The key goes in the tool's own header, and nowhere in what comes back.
    assert.ok(
      calls.every((call) =>
        Object.values(call.headers).some((value) =>
          value.includes("key-12345678"),
        ),
      ),
      tool,
    );
    assert.doesNotMatch(read.csv, /key-12345678/);
    assert.ok(calls.every((call) => call.url.protocol === "https:"));
  }
  // Tags come across, Rebrandly's one link at a time.
  const { fetch } = fakeLinkToolFetch();
  const rebrandly = await createLinkSwitch({ fetch }).read(
    "rebrandly",
    "key-12345678",
  );
  assert.deepEqual(parseCsv(rebrandly.csv).rows[1]?.cells[3], "help, support");

  // An account with more than one import's worth says so.
  const few = await createLinkSwitch({ fetch, limit: 2 }).read(
    "bitly",
    "key-12345678",
  );
  assert.equal(few.links, 2);
  assert.equal(few.more, true);

  // A bad key, and a tool that asks to slow down, read as what to do.
  const refused = fakeLinkToolFetch({ status: 401 });
  await assert.rejects(
    createLinkSwitch({ fetch: refused.fetch }).read("dub", "key-12345678"),
    (error: unknown) =>
      error instanceof HTTPException &&
      error.status === 400 &&
      /didn't accept that key/.test(error.message),
  );
  const slow = fakeLinkToolFetch({ status: 429 });
  await assert.rejects(
    createLinkSwitch({ fetch: slow.fetch }).read("bitly", "key-12345678"),
    (error: unknown) =>
      error instanceof HTTPException &&
      error.status === 502 &&
      /slow down/.test(error.message),
  );
  await assert.rejects(
    createLinkSwitch({
      fetch: (async () => {
        throw new Error("offline");
      }) as typeof globalThis.fetch,
    }).read("shortio", "key-12345678"),
    /Couldn't reach Short\.io/,
  );
});
