import assert from "node:assert/strict";
import test from "node:test";
import {
  browserOf,
  defaultQrDesign,
  isOnSite,
  linkDestinationSchema,
  linkImportLimits,
  linkImportNoDestination,
  moneyCell,
  parseLinkCsv,
  qrContent,
  qrDesignProblems,
  qrDesignSchema,
  shortLinkKeySchema,
  systemOf,
  withUtm,
} from "@repo/contracts";
import { decodeQR } from "qr/decode.js";
import sharp from "sharp";
import { isBot } from "../../src/modules/affiliates/links.js";
import { referrerHost } from "../../src/modules/analytics/store.js";
import { createQrCodes } from "../../src/modules/links/codes.js";
import { verdictOf } from "../../src/modules/links/health.js";
import { qrPng, qrSheet, readBack } from "../../src/modules/links/qr.js";
import {
  isExpired,
  isScan,
  locationFor,
  type ResolvedLink,
  visitorKey,
} from "../../src/modules/links/redirect.js";

const origin = "https://example.com";
const now = new Date("2026-12-09T12:00:00Z");
const link: ResolvedLink = {
  id: "link_1",
  key: "spring",
  destination: "/menu",
  utm: {},
  expiresAt: null,
  maxClicks: null,
  fallback: null,
  total: 0,
};
const logoAddress = `/media/${"a".repeat(32)}/mark.png`;

async function decodePng(png: Buffer) {
  const { data, info } = await sharp(png)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return decodeQR({
    width: info.width,
    height: info.height,
    data: new Uint8Array(data),
  });
}

test("a link goes to its page with the link as the source", () => {
  assert.equal(
    locationFor(link, "click", origin, now),
    "/menu?utm_source=link&utm_medium=short-link&utm_campaign=spring",
  );
  assert.equal(
    locationFor(link, "scan", origin, now),
    "/menu?utm_source=qr&utm_medium=qr&utm_campaign=spring",
  );
  // The admin's own tags win; a page elsewhere gets only theirs.
  assert.equal(
    locationFor(
      { ...link, utm: { source: "flyer", content: "front" } },
      "scan",
      origin,
      now,
    ),
    "/menu?utm_source=flyer&utm_medium=qr&utm_campaign=spring&utm_content=front",
  );
  assert.equal(
    locationFor(
      { ...link, destination: "https://shop.example.org/a?b=1" },
      "click",
      origin,
      now,
    ),
    "https://shop.example.org/a?b=1",
  );
  assert.equal(
    locationFor(
      {
        ...link,
        destination: "https://shop.example.org/a",
        utm: { campaign: "spring" },
      },
      "click",
      origin,
      now,
    ),
    "https://shop.example.org/a?utm_campaign=spring",
  );
  assert.equal(
    withUtm("/menu?x=1#top", { source: "a" }, origin),
    `${origin}/menu?x=1&utm_source=a#top`,
  );
});

test("an expired link goes to its fallback, or home", () => {
  const ended = { ...link, expiresAt: new Date(now.getTime() - 1000) };
  assert.equal(isExpired(ended, now), true);
  assert.equal(locationFor(ended, "click", origin, now).split("?")[0], "/");
  assert.equal(
    locationFor(
      { ...ended, fallback: "/sold-out" },
      "click",
      origin,
      now,
    ).split("?")[0],
    "/sold-out",
  );
  assert.equal(isExpired({ ...link, maxClicks: 3, total: 2 }, now), false);
  assert.equal(isExpired({ ...link, maxClicks: 3, total: 3 }, now), true);
  assert.equal(
    isExpired({ ...link, expiresAt: new Date(now.getTime() + 1000) }, now),
    false,
  );
});

test("destinations, keys and what's kept about a visit", () => {
  assert.equal(isOnSite("/menu"), true);
  assert.equal(isOnSite("https://example.org"), false);
  for (const refused of [
    "/go/other",
    "/r/abc",
    "/api/admin",
    "//evil.example",
    "http://plain.example",
    "javascript:alert(1)",
  ])
    assert.equal(
      linkDestinationSchema.safeParse(refused).success,
      false,
      refused,
    );
  assert.equal(linkDestinationSchema.safeParse("/menu?x=1").success, true);
  assert.equal(
    linkDestinationSchema.safeParse("https://shop.example.org/a").success,
    true,
  );
  assert.equal(shortLinkKeySchema.parse(" Spring-Menu "), "spring-menu");
  for (const refused of ["ab", "-ab", "ab-", "a b c", "a/b/c", "x".repeat(33)])
    assert.equal(shortLinkKeySchema.safeParse(refused).success, false, refused);

  assert.equal(isScan({ qr: "" }), true);
  assert.equal(isScan({}), false);
  assert.equal(
    referrerHost("https://www.instagram.com/p/1", "example.com"),
    "instagram.com",
  );
  assert.equal(referrerHost("https://example.com/menu", "example.com"), null);
  assert.equal(referrerHost("not a url", "example.com"), null);

  // With a visitor cookie, the visitor; without, a hash that changes daily.
  assert.equal(
    visitorKey({
      visitorId: "v1",
      ip: "1.2.3.4",
      userAgent: "x",
      secret: "s",
      now,
    }),
    "v:v1",
  );
  const today = visitorKey({
    visitorId: null,
    ip: "1.2.3.4",
    userAgent: "x",
    secret: "s",
    now,
  });
  const tomorrow = visitorKey({
    visitorId: null,
    ip: "1.2.3.4",
    userAgent: "x",
    secret: "s",
    now: new Date(now.getTime() + 24 * 3_600_000),
  });
  assert.match(today, /^h:[0-9a-f]{32}$/);
  assert.notEqual(today, tomorrow);
  assert.ok(!today.includes("1.2.3.4"));

  const iphone =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
  assert.equal(systemOf(iphone), "iOS");
  assert.equal(browserOf(iphone), "Safari");
  // Link previews are bots: sent on, never counted.
  assert.equal(isBot("facebookexternalhit/1.1"), true);
  assert.equal(isBot("Slackbot-LinkExpanding 1.0"), true);
  assert.equal(isBot(iphone), false);
});

test("a CSV of links: its columns, its rows and why a row can't be a link", () => {
  // Another tool's export: its short address isn't where a link goes.
  const other = parseLinkCsv(
    [
      "Short URL;Long URL;Custom back-half;Tags;Campaign",
      "https://sho.rt/abc;https://example.org/a;Spring-Menu;print | menu;spring",
    ].join("\n"),
  );
  assert.equal(other.ok, true);
  assert.deepEqual(other.ok && other.rows[0], {
    line: 2,
    text: "https://sho.rt/abc, https://example.org/a, Spring-Menu, print | menu, spring",
    input: {
      ...(other.ok ? other.rows[0]?.input : {}),
      key: "spring-menu",
      destination: "https://example.org/a",
      title: "",
      tags: ["print", "menu"],
      utm: { campaign: "spring" },
    },
    // A key column of its own: the key is the file's, not a moved one.
    move: null,
  });
  const rows = parseLinkCsv(
    [
      "key,url,name,tags,utm_source",
      "ok-one,/menu,Menu,,",
      "no,/menu,Too short,,",
      "mail,/menu,Mail,,someone@example.com",
      `tags,/menu,Tags,${"x".repeat(33)},`,
      ",/menu?ref=1,Random key,MENU; menu,",
      "ok-one,/again,Twice,,",
    ].join("\n"),
  );
  assert.ok(rows.ok);
  assert.deepEqual(
    rows.rows.map((row) => [row.line, row.input.key, row.input.tags]),
    [
      [2, "ok-one", []],
      [6, "", ["MENU"]],
    ],
  );
  assert.deepEqual(
    rows.refused.map((row) => [row.line, row.reason]),
    [
      [
        3,
        "Key: Use 3 to 32 lowercase letters, digits or -, starting and ending with a letter or digit",
      ],
      [4, "UTM: Leave email addresses out of tags"],
      [5, "Tags: Keep tags under 32 characters"],
      [7, 'Line 2 has the key "ok-one" already'],
    ],
  );
  assert.deepEqual(parseLinkCsv("Name,Notes\nA,B"), {
    ok: false,
    message: linkImportNoDestination,
  });
  assert.equal(parseLinkCsv("x".repeat(linkImportLimits.csv + 1)).ok, false);
  assert.equal(
    moneyCell([
      { currency: "gbp", amount: 1250 },
      { currency: "jpy", amount: 500 },
      { currency: "usd", amount: 0 },
    ]),
    "12.50 GBP; 500 JPY",
  );
  assert.equal(moneyCell([]), "");
});

test("a broken destination is one that answers 404, 410 or 5xx, or doesn't answer", () => {
  assert.equal(verdictOf({ status: "ok" }).state, "ok");
  assert.deepEqual(verdictOf({ status: "broken", code: 404 }), {
    state: "broken",
    status: 404,
    reason: "Answers 404",
  });
  assert.equal(
    verdictOf({ status: "unreachable", reason: "answered 503" }).state,
    "broken",
  );
  // Bot protection isn't a broken page.
  assert.equal(
    verdictOf({ status: "unreachable", reason: "answered 403" }).state,
    "ok",
  );
  assert.equal(
    verdictOf({ status: "unreachable", reason: "timed out" }).state,
    "broken",
  );
});

test("QR codes decode as the link with the scan marker, in every style", {
  timeout: 60_000,
}, async () => {
  const mark = await sharp({
    create: {
      width: 64,
      height: 64,
      channels: 4,
      background: { r: 47, g: 107, b: 255, alpha: 1 },
    },
  })
    .png()
    .toBuffer();
  const codes = createQrCodes(origin, {
    brand: async () => ({ ink: "#141b33", mark: logoAddress }),
    image: async (src) => (src === logoAddress ? new Uint8Array(mark) : null),
  });
  const content = qrContent(origin, "spring");
  assert.equal(content, "https://example.com/go/spring?qr");

  for (const dots of ["square", "rounded", "dots"] as const)
    for (const eyes of ["square", "rounded", "circle"] as const) {
      const design = qrDesignSchema.parse({
        dots,
        eyes,
        frame: "Scan to book",
      });
      const { drawn, problems, color } = await codes.draw("spring", design);
      assert.deepEqual(problems, [], `${dots}/${eyes}`);
      assert.equal(color, "#141b33");
      assert.equal(await readBack(drawn), content, `${dots}/${eyes}`);
      assert.match(drawn.svg, /^<svg/);
      assert.match(drawn.svg, /data:image\/png;base64,/);
    }

  // The PNG a person downloads reads back too, at its size.
  const { drawn } = await codes.draw("spring", defaultQrDesign);
  const png = await qrPng(drawn, 512);
  const meta = await sharp(png).metadata();
  assert.equal(meta.width, 512);
  assert.equal(await decodePng(png), content);

  // A pale colour, or one too close to the background, is refused.
  assert.ok(
    qrDesignProblems(qrDesignSchema.parse({ color: "#dddddd" }), "#141b33")
      .length > 0,
  );
  assert.ok(
    qrDesignProblems(
      qrDesignSchema.parse({ color: "#ffffff", background: "#000000" }),
      "#141b33",
    ).length > 0,
  );
  const pale = await codes.draw(
    "spring",
    qrDesignSchema.parse({ color: "#e0e0e0" }),
  );
  assert.ok(pale.problems.length > 0);
  // A picked image that isn't in the library can't go in the middle.
  assert.ok(
    qrDesignProblems(qrDesignSchema.parse({ logo: "custom" }), "#141b33")
      .length > 0,
  );

  // The print sheet is a one-page PDF.
  const pdf = await qrSheet(drawn, {
    size: "a6",
    url: "example.com/go/spring",
    color: "#141b33",
    title: "Spring menu",
  });
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  assert.match(pdf.toString("latin1"), /\/Count 1/);
});
