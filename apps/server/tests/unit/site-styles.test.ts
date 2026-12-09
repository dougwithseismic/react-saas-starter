import assert from "node:assert/strict";
import test from "node:test";
import {
  colorRef,
  colorStyleOf,
  defaultSiteStyles,
  isBuiltInStyle,
  layoutIssues,
  resolveSiteStyles,
  type SiteFont,
  type SiteStyles,
  sectionLayoutIssue,
  siteStylesCss,
  siteStylesSaveSchema,
  siteStylesSchema,
  stylesEdited,
} from "@repo/contracts";
import { Hono } from "hono";
import type { AppEnv } from "../../src/lib/context.js";
import type { Logger } from "../../src/lib/logger.js";
import { errorHandler } from "../../src/middleware/error-handler.js";
import type { Auth } from "../../src/modules/auth/auth.js";
import { sniff } from "../../src/modules/media/sniff.js";
import type { PreviewLinks } from "../../src/modules/pages/preview-links.js";
import { previewRoutes } from "../../src/modules/pages/preview-routes.js";
import {
  createGoogleFonts,
  googleCssUrl,
  parseGoogleCss,
} from "../../src/modules/site-styles/google-fonts.js";
import {
  sameDraftVersion,
  staleStyles,
} from "../../src/modules/site-styles/service.js";
import { colorRefsIn } from "../../src/modules/site-styles/usage.js";

// Site styles (PRD 77, part B): the CSS a set of styles makes, how stored
// styles meet the template's, the section props they add, and Google fonts
// copied to the library.

const edit = (change: (styles: SiteStyles) => Partial<SiteStyles>) => {
  const styles = structuredClone(defaultSiteStyles);
  return { ...styles, ...change(styles) };
};
const recolor = (id: string, light: string, dark = "") =>
  edit((styles) => ({
    colors: styles.colors.map((color) =>
      color.id === id ? { ...color, light, dark } : color,
    ),
  }));
const anton: SiteFont = {
  id: "f-anton1",
  family: "Anton",
  source: "google",
  category: "sans-serif",
  faces: [
    {
      weight: 400,
      style: "normal",
      src: `/media/${"a".repeat(32)}/original.woff2?v=1a2b3c4d`,
      unicodeRange: "U+0000-00FF",
    },
  ],
};

test("the template's own styles make no CSS, so nothing changes until one is edited", () => {
  assert.equal(siteStylesCss(defaultSiteStyles), "");
  assert.equal(stylesEdited(defaultSiteStyles), false);
  // Renaming changes no look.
  const renamed = edit((styles) => ({
    colors: styles.colors.map((color) =>
      color.id === "primary" ? { ...color, name: "Brand" } : color,
    ),
  }));
  assert.equal(stylesEdited(renamed), false);
  // Dark mode with no dark colours is still the template.
  assert.equal(siteStylesCss({ ...defaultSiteStyles, dark: true }), "");
});

test("changing Primary sets its variable on every site root, with no weight", () => {
  const css = siteStylesCss(recolor("primary", "#0055ff"));
  assert.equal(css, ":where(.site){--primary:#0055ff;}");
  assert.equal(colorRef("primary"), "var(--primary)");
  assert.equal(colorStyleOf("var(--primary)"), "primary");
  assert.equal(colorStyleOf("var(--c-ab12cd)"), "c-ab12cd");
  assert.equal(colorStyleOf("var(--nope)"), null);
  assert.equal(colorStyleOf("#fff"), null);
});

test("dark colours follow the visitor's setting, and the editor's canvas can force either", () => {
  const styles = {
    ...recolor("page", "#ffffff", "#101010"),
    dark: true,
  };
  const css = siteStylesCss(styles);
  assert.match(
    css,
    /@media \(prefers-color-scheme: dark\)\{:where\(\.site\)\{--page:#101010;color-scheme:dark;\}\}/,
  );
  assert.match(
    css,
    /:where\(\[data-scheme="light"\] \.site\)\{--page:#ffffff;color-scheme:light;\}/,
  );
  assert.match(
    css,
    /:where\(\[data-scheme="dark"\] \.site\)\{--page:#101010;color-scheme:dark;\}/,
  );
  // The forced schemes come after the visitor's, so they win.
  assert.ok(
    css.indexOf("prefers-color-scheme") < css.indexOf('data-scheme="light"'),
  );
  // Off: the dark values stay saved but aren't used.
  assert.equal(siteStylesCss({ ...styles, dark: false }), "");
});

test("text styles set only what changed, with sizes at each breakpoint", () => {
  const styles = edit((draft) => ({
    text: [
      ...draft.text.map((style) =>
        style.id === "h1"
          ? { ...style, size: { desktop: 120, tablet: 64 }, weight: 700 }
          : style,
      ),
      {
        id: "x-quote1",
        name: "Quote",
        font: "display",
        size: { desktop: 40, phone: 24 },
        case: "uppercase" as const,
      },
    ],
  }));
  const css = siteStylesCss(styles);
  assert.match(css, /:where\(\.site \.t-h1\)\{font-weight:700;\}/);
  // A built-in's desktop size can't reach the template's smaller frames.
  assert.match(
    css,
    /@container page \(min-width: 1280px\)\{:where\(\.site \.t-h1\)\{font-size:120px;\}\}/,
  );
  // Nor its tablet size the template's phone size.
  assert.match(
    css,
    /@container page \(min-width: 810px\) and \(max-width: 1279\.98px\)\{:where\(\.site \.t-h1\)\{font-size:64px;\}\}/,
  );
  // A new style's desktop size is its size everywhere it isn't overridden.
  assert.match(
    css,
    /:where\(\.site \.t-x-quote1\)\{font-family:var\(--font-display\);font-size:40px;text-transform:uppercase;\}/,
  );
  assert.match(
    css,
    /@container page \(max-width: 809\.98px\)\{:where\(\.site \.t-x-quote1\)\{font-size:24px;\}\}/,
  );
});

test("link styles colour text links and the sections that pick them", () => {
  const styles = edit((draft) => ({
    links: [
      {
        ...(draft.links[0] as SiteStyles["links"][number]),
        color: "var(--primary)",
        underline: "hover" as const,
      },
      {
        id: "l-footer",
        name: "Footer",
        color: "#ffffff",
        hover: "var(--primary)",
        underline: "always" as const,
      },
    ],
  }));
  const css = siteStylesCss(styles);
  assert.match(
    css,
    /:where\(\.site :is\(p, li, blockquote, dd, td, figcaption\) a:not\(\[class\]\)\)\{color:var\(--primary\);text-decoration:none;text-underline-offset:0\.18em;\}/,
  );
  assert.match(
    css,
    /:where\(\.site :is\(p, li, blockquote, dd, td, figcaption\) a:not\(\[class\]\):hover\)\{text-decoration:underline;\}/,
  );
  assert.match(
    css,
    /:where\(\.site \.ls-l-footer a:not\(\[class\]\)\)\{color:#ffffff;text-decoration:underline;/,
  );
  assert.match(
    css,
    /:where\(\.site \.ls-l-footer a:not\(\[class\]\):hover\)\{color:var\(--primary\);\}/,
  );
});

test("fonts load from the media library only, and a role swaps the template's", () => {
  const styles = {
    ...defaultSiteStyles,
    fonts: [anton],
    roles: { display: anton.id, body: "" },
  };
  const css = siteStylesCss(styles);
  assert.ok(
    css.startsWith(
      `@font-face{font-family:"Anton";src:url("/media/${"a".repeat(32)}/original.woff2?v=1a2b3c4d") format("woff2");font-weight:400;font-style:normal;font-display:swap;unicode-range:U+0000-00FF;}`,
    ),
    css,
  );
  assert.match(
    css,
    /:where\(\.site\)\{--font-display:"Anton", ui-sans-serif, system-ui, sans-serif;\}/,
  );
  assert.ok(siteStylesSchema.safeParse(styles).success);
  // Anywhere else, or a role naming no font, isn't taken.
  for (const src of [
    "https://fonts.gstatic.com/s/anton/v1/a.woff2",
    "/media/../../etc/passwd",
    `/media/${"a".repeat(32)}/a.woff2");}body{color:red`,
  ]) {
    const off = {
      ...styles,
      fonts: [{ ...anton, faces: [{ ...anton.faces[0], src }] }],
    };
    assert.equal(siteStylesSchema.safeParse(off).success, false, src);
  }
  assert.equal(
    siteStylesSchema.safeParse({
      ...defaultSiteStyles,
      roles: { display: "f-gone00", body: "" },
    }).success,
    false,
  );
  assert.equal(
    siteStylesSchema.safeParse({
      ...defaultSiteStyles,
      fonts: [{ ...anton, family: 'Anton"; } body { x' }],
    }).success,
    false,
  );
});

test("stored styles sit over the template's, and anything unreadable is the template", () => {
  assert.deepEqual(resolveSiteStyles(null), defaultSiteStyles);
  assert.deepEqual(resolveSiteStyles({ colors: "x" }), defaultSiteStyles);
  const stored = {
    ...defaultSiteStyles,
    colors: [
      { id: "c-brand1", name: "Brand", light: "#123456", dark: "" },
      { id: "primary", name: "Primary", light: "#0055ff", dark: "" },
    ],
    text: [],
    links: [],
  };
  const resolved = resolveSiteStyles(stored);
  assert.equal(resolved.colors.length, defaultSiteStyles.colors.length + 1);
  assert.deepEqual(resolved.colors[0], stored.colors[1]);
  assert.equal(resolved.colors.at(-1)?.id, "c-brand1");
  assert.equal(resolved.text.length, defaultSiteStyles.text.length);
  assert.equal(resolved.links[0]?.id, "link");
  assert.ok(isBuiltInStyle("primary"));
  assert.ok(isBuiltInStyle("h1"));
  assert.ok(isBuiltInStyle("link"));
  assert.equal(isBuiltInStyle("c-brand1"), false);
});

test("text layers take a new text style, and sections take per-breakpoint layout and a link style", () => {
  assert.deepEqual(layoutIssues("Text", { preset: "x-quote1" }), []);
  assert.deepEqual(layoutIssues("Text", { preset: "h2" }), []);
  assert.deepEqual(layoutIssues("Text", { preset: "quote" }), ["preset"]);
  assert.deepEqual(
    layoutIssues("HomeHero", {
      style: {
        desktop: { paddingTop: "120px" },
        phone: { display: "none", marginBottom: "0px" },
      },
      linkStyle: "l-footer",
    }),
    [],
  );
  assert.equal(sectionLayoutIssue({}), null);
  assert.equal(
    sectionLayoutIssue({ style: { phone: { color: "red" } } }),
    "style",
  );
  assert.equal(
    sectionLayoutIssue({ style: { watch: { display: "none" } } }),
    "style",
  );
  assert.equal(
    sectionLayoutIssue({
      style: { phone: { paddingTop: "1px;}body{color:red" } },
    }),
    "style",
  );
  assert.equal(sectionLayoutIssue({ linkStyle: "footer" }), "linkStyle");
  assert.deepEqual(layoutIssues("HomeHero", { linkStyle: "nope" }), [
    "linkStyle",
  ]);
});

test("font files are known by their first bytes", () => {
  const bytes = (head: string | number[]) =>
    new Uint8Array([
      ...(typeof head === "string"
        ? [...head].map((char) => char.charCodeAt(0))
        : head),
      0,
      0,
      0,
      0,
    ]);
  const kind = (head: string | number[]) => {
    const result = sniff(bytes(head));
    return result.ok ? `${result.kind} ${result.mime}` : result.reason;
  };
  assert.equal(kind("wOF2"), "font font/woff2");
  assert.equal(kind("wOFF"), "font font/woff");
  assert.equal(kind("OTTO"), "font font/otf");
  assert.equal(kind([0, 1, 0, 0]), "font font/ttf");
});

const googleCss = `/* cyrillic */
@font-face {
  font-family: 'Anton';
  font-style: normal;
  font-weight: 400;
  font-display: swap;
  src: url(https://fonts.gstatic.com/s/anton/v25/cyrillic.woff2) format('woff2');
  unicode-range: U+0301, U+0400-045F;
}
/* latin-ext */
@font-face {
  font-family: 'Anton';
  font-style: normal;
  font-weight: 400;
  font-display: swap;
  src: url(https://fonts.gstatic.com/s/anton/v25/latin-ext.woff2) format('woff2');
  unicode-range: U+0100-02BA;
}
/* latin */
@font-face {
  font-family: 'Anton';
  font-style: normal;
  font-weight: 400;
  font-display: swap;
  src: url(https://fonts.gstatic.com/s/anton/v25/latin.woff2) format('woff2');
  unicode-range: U+0000-00FF;
}
/* latin */
@font-face {
  font-family: 'Anton';
  font-style: normal;
  font-weight: 700;
  font-display: swap;
  src: url(https://evil.example.com/latin.woff2) format('woff2');
}`;

test("a Google stylesheet's faces are read from Google's own host, latin scripts only", () => {
  assert.equal(
    googleCssUrl({
      family: "Open Sans",
      weights: [700, 400, 400],
      italic: false,
    }),
    "https://fonts.googleapis.com/css2?family=Open+Sans:wght@400;700&display=swap",
  );
  assert.equal(
    googleCssUrl({ family: "Inter", weights: [400, 700], italic: true }),
    "https://fonts.googleapis.com/css2?family=Inter:ital,wght@0,400;0,700;1,400;1,700&display=swap",
  );
  const faces = parseGoogleCss(googleCss);
  assert.deepEqual(
    faces.map((face) => [face.subset, face.weight, face.url.split("/").at(-1)]),
    [
      ["latin-ext", 400, "latin-ext.woff2"],
      ["latin", 400, "latin.woff2"],
    ],
  );
  assert.equal(faces[1]?.unicodeRange, "U+0000-00FF");
});

test("adding a Google font copies its files into the library's Fonts folder", async () => {
  const fetched: string[] = [];
  const uploads: { filename: string; folder?: string; size: number }[] = [];
  const fonts = createGoogleFonts({
    fetch: async (input) => {
      const url = String(input);
      fetched.push(url);
      if (url.startsWith("https://fonts.googleapis.com/"))
        return new Response(googleCss);
      return new Response(new Uint8Array([0x77, 0x4f, 0x46, 0x32, 1, 2]));
    },
    media: {
      upload: (async (
        _actor: string,
        meta: { filename: string; folder?: string },
        bytes: Uint8Array,
      ) => {
        uploads.push({ ...meta, size: bytes.length });
        const n = String(uploads.length).padStart(32, "0");
        return { src: `/media/${n}/original.woff2?v=0000000${uploads.length}` };
      }) as never,
    },
  });
  const font = await fonts.add("admin-1", {
    family: "anton",
    weights: [400],
    italic: false,
  });
  assert.equal(font.family, "Anton");
  assert.equal(font.source, "google");
  assert.equal(font.faces.length, 2);
  assert.ok(font.faces.every((face) => face.src.startsWith("/media/")));
  assert.deepEqual(
    uploads.map((upload) => [upload.filename, upload.folder]),
    [
      ["anton-400-latin-ext.woff2", "Fonts"],
      ["anton-400-latin.woff2", "Fonts"],
    ],
  );
  // Never the evil host the stylesheet named.
  assert.ok(
    fetched.every((url) =>
      /^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(url),
    ),
  );

  // No such family: Google's 400 twice is a 404.
  const missing = createGoogleFonts({
    fetch: async () => new Response("", { status: 400 }),
    media: { upload: (async () => ({})) as never },
  });
  await assert.rejects(
    missing.add("admin-1", {
      family: "Nope Sans",
      weights: [400],
      italic: false,
    }),
    (error: { status?: number }) => error.status === 404,
  );
});

test("a layer's colour styles are read from anywhere in what it stores", () => {
  const content = {
    ROOT: { type: "div", props: {}, nodes: ["a"] },
    a: {
      type: { resolvedName: "Text" },
      props: {
        color: colorRef("c-1a2b3c"),
        styles: { base: { background: "var( --c-zz9900 )" } },
        // The template's own colours aren't the site's to remove.
        border: colorRef("primary"),
      },
    },
  };
  assert.deepEqual([...colorRefsIn(content, null, undefined)].sort(), [
    "c-1a2b3c",
    "c-zz9900",
  ]);
  // In custom code, as text, too.
  assert.deepEqual(
    [...colorRefsIn("a { color: var(--c-abcdef, #000) }")],
    ["c-abcdef"],
  );
  // Not a longer name that starts alike, or one too short.
  assert.equal(
    colorRefsIn("var(--c-abcdefg) var(--c-abcdef-2) var(--c-abc)").size,
    0,
  );
});

test("a styles save is written only on the version it was made on", () => {
  const stored = { updatedAt: new Date("2026-12-09T10:00:00.123Z") };
  // Saying nothing is as before: no check.
  assert.equal(sameDraftVersion(stored, undefined), true);
  assert.equal(sameDraftVersion(undefined, undefined), true);
  // The same moment, however it's written.
  assert.equal(sameDraftVersion(stored, "2026-12-09T10:00:00.123Z"), true);
  assert.equal(sameDraftVersion(stored, "2026-12-09T11:00:00.123+01:00"), true);
  assert.equal(sameDraftVersion(stored, "2026-12-09T10:00:00.122Z"), false);
  // Made before there were any: only while there still aren't.
  assert.equal(sameDraftVersion(undefined, null), true);
  assert.equal(sameDraftVersion(stored, null), false);
  assert.equal(sameDraftVersion(undefined, "2026-12-09T10:00:00.123Z"), false);
  const refused = staleStyles();
  assert.equal(refused.status, 409);
  assert.deepEqual(refused.cause, { code: "CONFLICT" });

  // The body is a set of styles with the version beside it, and the
  // styles' own checks still apply.
  const styles = structuredClone(defaultSiteStyles);
  const parsed = siteStylesSaveSchema.parse({
    ...styles,
    baseUpdatedAt: "2026-12-09T10:00:00.123Z",
  });
  assert.equal(parsed.baseUpdatedAt, "2026-12-09T10:00:00.123Z");
  assert.equal(siteStylesSaveSchema.parse(styles).baseUpdatedAt, undefined);
  assert.equal(
    siteStylesSaveSchema.parse({ ...styles, baseUpdatedAt: null })
      .baseUpdatedAt,
    null,
  );
  assert.equal(
    siteStylesSaveSchema.safeParse({ ...styles, baseUpdatedAt: "yesterday" })
      .success,
    false,
  );
  assert.equal(
    siteStylesSaveSchema.safeParse({
      ...styles,
      roles: { ...styles.roles, display: "f-nofont" },
    }).success,
    false,
  );
});

test("a preview link's page carries the draft styles, and none while they're the template's", async () => {
  const opened = {
    page: {
      slug: "about",
      title: "About",
      content: { ROOT: { type: "div", props: {}, nodes: [] } },
      publishedAt: null,
    },
    header: null,
    footer: null,
    expiresAt: "2026-12-16T10:00:00.000Z",
  };
  const links = { open: async () => opened } as unknown as PreviewLinks;
  const draft = recolor("primary", "#ff0055");
  const answer = async (styles: () => Promise<SiteStyles | null>) => {
    const root = new Hono<AppEnv>();
    root.onError(errorHandler({ error() {} } as unknown as Logger));
    root.route("/api", previewRoutes({} as Auth, links, { styles }));
    const response = await root.request(`/api/preview/${"b".repeat(43)}`);
    assert.equal(response.status, 200);
    return (await response.json()) as { styles?: SiteStyles };
  };
  assert.deepEqual((await answer(async () => draft)).styles, draft);
  assert.equal("styles" in (await answer(async () => null)), false);
});
