import assert from "node:assert/strict";
import test from "node:test";
import {
  cleanFilePath,
  defaultSiteHeaders,
  fileContentType,
  filePathProblem,
  filePresets,
  headerNameProblem,
  headerPresets,
  headersFor,
  siteFileInputSchema,
  siteHeadersInputSchema,
} from "@repo/contracts";
import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import { siteHeaders } from "../../src/modules/seo/site-files.js";

// Response headers and fixed-path files (PRD 80, part E).
test("the most specific header rule wins, one header per name", () => {
  const rules = [
    { path: "/*", name: "X-Robots-Tag", value: "all" },
    { path: "/blog/*", name: "x-robots-tag", value: "noindex" },
    { path: "/blog/launch", name: "X-Robots-Tag", value: "none" },
    { path: "/*", name: "X-Other", value: "1" },
    { path: "/", name: "X-Home", value: "yes" },
  ];
  assert.deepEqual(headersFor(rules, "/pricing"), [
    { name: "X-Robots-Tag", value: "all" },
    { name: "X-Other", value: "1" },
  ]);
  assert.deepEqual(headersFor(rules, "/blog"), [
    { name: "x-robots-tag", value: "noindex" },
    { name: "X-Other", value: "1" },
  ]);
  assert.deepEqual(headersFor(rules, "/blog/launch"), [
    { name: "X-Robots-Tag", value: "none" },
    { name: "X-Other", value: "1" },
  ]);
  // A prefix doesn't match a longer word.
  assert.equal(
    headersFor(rules, "/blogroll").find((h) => h.name === "X-Robots-Tag")
      ?.value,
    "all",
  );
  assert.ok(headersFor(rules, "/").some((h) => h.name === "X-Home"));
  // Pages answer whatever the case, and so do their rules.
  assert.equal(
    headersFor(rules, "/BLOG/Launch").find((h) => h.name === "X-Robots-Tag")
      ?.value,
    "none",
  );
  assert.ok(!headersFor(rules, "/about").some((h) => h.name === "X-Home"));
});

test("header names the site sets itself, or that break a response, are refused", () => {
  for (const name of [
    "Set-Cookie",
    "content-type",
    "Location",
    "Cache-Control",
    "Sec-Fetch-Mode",
    "X-Render",
    "Access-Control-Allow-Credentials",
    "Access-Control-Allow-Origin",
    "Clear-Site-Data",
    "Refresh",
    "CDN-Cache-Control",
    "Content-Disposition",
    "Bad Name",
    "X:Y",
    "",
  ])
    assert.ok(headerNameProblem(name), name);
  for (const name of [
    "Content-Security-Policy",
    "Referrer-Policy",
    "X-Frame-Options",
    "Link",
    "Cross-Origin-Resource-Policy",
  ])
    assert.equal(headerNameProblem(name), null, name);
  // Only plain text goes in a value: a curly quote can't be sent.
  for (const value of ["default-src \u2018self\u2019", "a\x01b", "a\nb"])
    assert.equal(
      siteHeadersInputSchema.safeParse({
        headers: [{ path: "/*", name: "X-A", value }],
      }).success,
      false,
      value,
    );
  // Every preset saves as written.
  for (const preset of headerPresets)
    assert.ok(
      siteHeadersInputSchema.safeParse({ headers: preset.headers }).success,
      preset.label,
    );
});

test("files go at the top level or under /.well-known, and never over the site's own", () => {
  assert.equal(
    cleanFilePath(" .well-known/security.txt/ "),
    "/.well-known/security.txt",
  );
  for (const path of [
    "/ads.txt",
    "/app-ads.txt",
    "/googleabc123.html",
    "/manifest.webmanifest",
    "/.well-known/security.txt",
    "/.well-known/apple-app-site-association",
    "/.well-known/nested/thing.json",
  ])
    assert.equal(filePathProblem(path), null, path);
  for (const path of [
    "/",
    "/robots.txt",
    "/Sitemap.xml",
    "/llms.txt",
    "/index.html",
    "/ads",
    "/script.js",
    "/blog/ads.txt",
    "/.well-known/../x.txt",
    "/.well-known//x.txt",
    "/.well-known/acme-challenge/token",
    "/.well-known/PKI-Validation/file.txt",
    "/openapi.json",
    "/über.txt",
    "/a b.txt",
  ])
    assert.ok(filePathProblem(path), path);
  for (const preset of filePresets)
    assert.ok(
      siteFileInputSchema.safeParse({
        path: preset.path,
        content: preset.content,
      }).success,
      preset.label,
    );
});

test("a file's type comes from its name, or its contents when it has no extension", () => {
  assert.equal(fileContentType("/ads.txt", "{}"), "text/plain; charset=utf-8");
  assert.equal(
    fileContentType("/.well-known/assetlinks.json", "[]"),
    "application/json; charset=utf-8",
  );
  assert.equal(
    fileContentType("/.well-known/apple-app-site-association", '{"a":1}'),
    "application/json; charset=utf-8",
  );
  assert.equal(
    fileContentType("/.well-known/thing", "plain words"),
    "text/plain; charset=utf-8",
  );
  assert.equal(
    siteFileInputSchema.safeParse({ path: "/x.json", content: "{bad" }).success,
    false,
  );
});

test("header rules replace the secure defaults on site answers only", async () => {
  const rules = [
    { path: "/*", name: "Referrer-Policy", value: "strict-origin" },
    {
      path: "/*",
      name: "Content-Security-Policy",
      value: "frame-ancestors 'self'",
    },
    { path: "/*", name: "X-Site", value: "yes" },
  ];
  const app = new Hono();
  app.use(
    "*",
    siteHeaders(async () => rules),
  );
  app.use("*", secureHeaders());
  const answered = { "X-Render": "on" };
  app.get("/pricing", (c) => c.body("page", 200, answered));
  app.get("/file.html", (c) =>
    c.body("file", 200, { ...answered, "Content-Security-Policy": "sandbox" }),
  );
  app.get("/admin/users", (c) => c.body("shell", 200, answered));
  app.get("/elsewhere", (c) => c.body("unmarked", 200));

  const page = await app.request("/pricing");
  assert.equal(page.headers.get("Referrer-Policy"), "strict-origin");
  assert.equal(page.headers.get("X-Site"), "yes");
  assert.equal(page.headers.get("X-Frame-Options"), "SAMEORIGIN");
  // Policies add up rather than replace a file's sandbox.
  const file = await app.request("/file.html");
  assert.match(file.headers.get("Content-Security-Policy") ?? "", /sandbox/);
  assert.match(
    file.headers.get("Content-Security-Policy") ?? "",
    /frame-ancestors/,
  );
  for (const path of ["/admin/users", "/elsewhere"]) {
    const left = await app.request(path);
    assert.equal(left.headers.get("X-Site"), null, path);
    assert.equal(left.headers.get("Referrer-Policy"), "no-referrer", path);
  }
});

test("the defaults the admin screen lists are what the server sends", async () => {
  const app = new Hono();
  app.use("*", secureHeaders());
  app.get("/", (c) => c.body("ok"));
  const response = await app.request("/");
  for (const { name, value } of defaultSiteHeaders)
    assert.equal(response.headers.get(name), value, name);
});
