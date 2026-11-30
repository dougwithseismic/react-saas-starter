import assert from "node:assert/strict";
import test from "node:test";
import {
  cleanRedirectPath,
  headFor,
  matchRedirect,
  parseRedirectCsv,
  redirectRules,
  siteRedirectInputSchema,
} from "@repo/contracts";
import { composePage, composeShell } from "../../src/modules/seo/renderer.js";

// Redirect rules, custom code and site icons (PRD 80), without a database.
const why = (input: unknown) => {
  const parsed = siteRedirectInputSchema.safeParse(input);
  return parsed.success ? null : parsed.error.issues[0]?.message;
};

test("old addresses are stored with one leading slash and no trailing one", () => {
  assert.equal(cleanRedirectPath("old-page/"), "/old-page");
  assert.equal(cleanRedirectPath(" //blog/post// "), "/blog/post");
  assert.equal(cleanRedirectPath("/blog/*"), "/blog/*");
  assert.equal(cleanRedirectPath("blog//*"), "/blog/*");
  assert.equal(cleanRedirectPath("/*"), "/*");
  assert.equal(cleanRedirectPath("/"), "/");
  // Escapes are decoded as a request's path is, so either spelling matches.
  assert.equal(cleanRedirectPath("/%C3%BCber-uns"), "/über-uns");
  assert.equal(cleanRedirectPath("/100%25"), "/100%25");
});

test("redirects refuse addresses they can't or shouldn't catch, and say why", () => {
  assert.equal(why({ from: "/old", to: "/new" }), null);
  assert.equal(why({ from: "/old.html", to: "https://example.com/x" }), null);
  assert.equal(why({ from: "/blog/*", to: "/articles/*" }), null);
  assert.equal(why({ from: "/blog/*", to: "/*" }), null);
  for (const [input, message] of [
    [{ from: "", to: "/x" }, "Say which old address"],
    [{ from: "/", to: "/x" }, "The home page can't be redirected"],
    [{ from: "/*", to: "/x" }, "A redirect can't catch every address"],
    [{ from: "/a?b=1", to: "/x" }, /query/],
    [{ from: "/a b", to: "/x" }, /spaces/],
    [{ from: "/bl*g", to: "/x" }, /only end the address/],
    [{ from: "/blog*", to: "/x" }, /only end the address/],
    [{ from: "/admin/users", to: "/x" }, /belongs to the app/],
    [{ from: "/api/*", to: "/x" }, /belongs to the app/],
    [{ from: "/organisation/x", to: "/x" }, /belongs to the app/],
    [{ from: "/organisation", to: "/x" }, /belongs to the app/],
    [{ from: "/sitemap.xml", to: "/x" }, /site's own files/],
    [{ from: "/og/*", to: "/x" }, /site's own files/],
    [{ from: "/a", to: "" }, "Say where it goes"],
    [{ from: "/a", to: "/b c" }, "Leave out spaces"],
    [{ from: "/a", to: "/b/*" }, /only when the old one ends with/],
    [{ from: "/a/*", to: "/b*/c" }, /only end the new address/],
    [{ from: "/a", to: "//evil.example" }, /single \//],
    [{ from: "/a", to: "/a/" }, "It can't redirect to itself"],
    [{ from: "/a", to: "http://example.com" }, "Use an https:// address"],
    [{ from: "/a", to: "javascript:alert(1)" }, "Use an https:// address"],
    [{ from: "/a", to: "pricing" }, /site address like \/pricing/],
    [{ from: "/a", to: "/b", status: 307 }, /./],
  ] as const) {
    const said = why(input);
    assert.ok(said, JSON.stringify(input));
    if (typeof message === "string") assert.equal(said, message);
    else assert.match(said, message);
  }
  // A site target is tidied too; status defaults to permanent.
  assert.deepEqual(siteRedirectInputSchema.parse({ from: "a/", to: "/b/" }), {
    from: "/a",
    to: "/b",
    status: 301,
  });
});

test("an exact redirect wins, then the longest wildcard, which carries the rest", () => {
  const rules = redirectRules([
    { from: "/blog/*", to: "/articles/*", status: 301 },
    { from: "/blog/news/*", to: "/updates", status: 302 },
    { from: "/blog/about", to: "/about", status: 301 },
    { from: "/docs/*", to: "https://docs.example.com/*", status: 301 },
    { from: "/old/*", to: "/*", status: 301 },
  ]);
  const at = (path: string) => matchRedirect(rules, path)?.location ?? null;
  assert.equal(at("/blog/about"), "/about");
  assert.equal(at("/blog/hello/world"), "/articles/hello/world");
  assert.equal(at("/blog"), "/articles");
  assert.equal(at("/blog/news/today"), "/updates");
  assert.equal(matchRedirect(rules, "/blog/news")?.rule.status, 302);
  assert.equal(at("/docs/start"), "https://docs.example.com/start");
  assert.equal(at("/old/pricing"), "/pricing");
  assert.equal(at("/old"), "/");
  assert.equal(at("/blogger"), null, "a prefix stops at a slash");
  assert.equal(at("/elsewhere"), null);
});

test("a CSV takes from,to[,status] rows and says why it skips the rest", () => {
  const { rows, refused } = parseRedirectCsv(
    [
      "﻿Source,Destination,Status",
      "/a,/b",
      '"/c";"https://example.com/d,e";302',
      "/f\t/g\t301",
      "",
      "/h,/i,308",
      "/admin,/x",
      '"/j","say ""hi""",301',
      "/k/",
    ].join("\r\n"),
  );
  assert.deepEqual(
    rows.map((row) => [row.line, row.input]),
    [
      [2, { from: "/a", to: "/b", status: 301 }],
      [3, { from: "/c", to: "https://example.com/d,e", status: 302 }],
      [4, { from: "/f", to: "/g", status: 301 }],
    ],
  );
  assert.deepEqual(
    refused.map((row) => [row.line, row.reason]),
    [
      [6, "Use 301 or 302 for the status"],
      [7, "That address belongs to the app, so it can't be redirected"],
      [8, "Leave out spaces"],
      [9, "Say where it goes"],
    ],
  );
  // Without a header, the first line is a redirect.
  assert.equal(parseRedirectCsv("/x,/y").rows.length, 1);
});

test("custom code goes between markers: site and page code in the head, the rest after the data", () => {
  const template =
    '<!doctype html><html><head><title>App</title></head><body><div id="root"></div></body></html>';
  const result = {
    status: 200,
    html: "<main></main>",
    head: headFor({
      origin: "https://example.com",
      path: "/",
      title: "Home",
      description: "",
    }),
    css: "",
    state: {},
    holdMain: false,
  };
  const html = composePage(
    { html: template, css: [] },
    {
      ...result,
      pageHead: '<meta name="page" content="$1">',
    },
    { headCode: "<script>site()</script>", bodyEndCode: "<div id=chat></div>" },
  );
  const head = html.slice(0, html.indexOf("</head>"));
  assert.ok(
    head.endsWith(
      '<!--site-code--><script>site()</script><!--/site-code--><!--page-code--><meta name="page" content="$1"><!--/page-code-->',
    ),
  );
  assert.match(
    html,
    /<script id="__SSR__" type="application\/json">\{\}<\/script><!--site-code-end--><div id=chat><\/div><!--\/site-code-end--><\/body>/,
  );
  // No code, no markers.
  const plain = composePage({ html: template, css: [] }, result, {
    headCode: "",
    bodyEndCode: "",
  });
  assert.ok(!plain.includes("site-code"));
  assert.ok(!plain.includes("page-code"));
});

test("the site's icons go in every page's head, the app's shell too, escaped", () => {
  const template = {
    html: '<!doctype html><html><head><title>App</title></head><body><div id="root"></div></body></html>',
    css: [],
  };
  const site = {
    headCode: "",
    bodyEndCode: "",
    favicon: '/media/a/original.svg?x="1"',
    appIcon: "https://cdn.example.com/app.png",
  };
  const icons =
    '<link data-site-icon rel="icon" href="/media/a/original.svg?x=&quot;1&quot;"><link data-site-icon rel="apple-touch-icon" href="https://cdn.example.com/app.png">';
  const shell = composeShell(template, true, site);
  assert.ok(
    shell.includes(`<meta name="robots" content="noindex">${icons}</head>`),
  );
  const page = composePage(
    template,
    {
      status: 200,
      html: "<main></main>",
      head: { meta: [{ title: "Home" }], links: [] },
      css: "",
      state: {},
      holdMain: false,
    },
    site,
  );
  assert.ok(page.includes(icons));
  // None set, nothing added.
  assert.equal(
    composeShell(template, false, { headCode: "", bodyEndCode: "" }),
    template.html,
  );
  assert.ok(!composeShell(template, true).includes("data-site-icon"));
});
