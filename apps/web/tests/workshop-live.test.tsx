/*
 * The workshop's live edits (PRD 108, part B): props and tokens kept in the
 * address, compact and capped; what a frame takes from a message, and
 * nothing it shouldn't; the tokens panel's model of tokens.css and the
 * site's colours; and the typed props form's fields.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type DesignProp, defaultSiteStyles } from "@repo/contracts";
import { WorkshopState } from "@repo/ui/workshop";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { blockFields, blockProps } from "../src/features/design/block-frame";
import {
  decodeEdits,
  editsParam,
  encodeEdits,
  isJsonValue,
  isSafeTokenValue,
  type Json,
  livePatch,
  liveProp,
  liveTokensCss,
  propsPatch,
  readLiveMessage,
  stateAllowed,
} from "../src/features/design/live-edits";
import { propFields } from "../src/features/design/props-panel";
import {
  workshopEditLimit,
  workshopSearch,
} from "../src/features/design/search";
import {
  changedTokensCss,
  compactEdits,
  editCount,
  editSide,
  editTarget,
  liveTokens,
  parseTokens,
  readTokenEdits,
  resolveValue,
  themeGroup,
  themeValues,
  tidyTokenValue,
  tokenGroups,
  tokenKind,
  withSiteEdits,
} from "../src/features/design/tokens";
import {
  type LiveMessage,
  workshopEntry,
} from "../src/features/design/workshop";

// A path, not a URL: jsdom's URL isn't the one node:fs takes.
const tokensCss = readFileSync(
  join(
    dirname(fileURLToPath(import.meta.url)),
    "../../../packages/ui/src/tokens.css",
  ),
  "utf8",
);
const tokens = parseTokens(tokensCss);
const byName = new Map(
  tokens.filter((token) => !token.theme).map((token) => [token.name, token]),
);

describe("edits in the address", () => {
  it("are their JSON, base64url, and read back whole", () => {
    const edits = { title: "Prix — été ✓", count: 3, on: false, list: [1] };
    const param = encodeEdits(edits);
    expect(param).toMatch(/^[\w-]+$/);
    expect(decodeEdits(param)).toEqual(edits);
  });

  it("read nothing from what isn't an edit", () => {
    expect(decodeEdits(undefined)).toBeNull();
    expect(decodeEdits("")).toBeNull();
    expect(decodeEdits("%%%")).toBeNull();
    expect(decodeEdits(encodeEdits([1, 2] as never))).toBeNull();
    expect(decodeEdits(btoa("not json"))).toBeNull();
  });

  it("keep nothing for no edits, and nothing over the cap", () => {
    expect(editsParam(null)).toEqual({ param: undefined, tooLarge: false });
    expect(editsParam({})).toEqual({ param: undefined, tooLarge: false });
    expect(editsParam({ title: "Hi" }).param).toBe(
      encodeEdits({ title: "Hi" }),
    );
    const long = { title: "x".repeat(workshopEditLimit) };
    expect(editsParam(long)).toEqual({ param: undefined, tooLarge: true });
  });

  it("are only what differs from the state, a list whole", () => {
    expect(
      propsPatch(
        { title: "A", items: [1, 2], keep: { a: 1 }, gone: "x" },
        { title: "B", items: [1, 3], keep: { a: 1 }, added: true },
      ),
    ).toEqual({ title: "B", items: [1, 3], gone: null, added: true });
    expect(propsPatch({ a: 1 }, { a: 1 })).toEqual({});
  });

  it("are plain data only", () => {
    expect(isJsonValue({ a: [1, "b", null, { c: true }] })).toBe(true);
    expect(isJsonValue({ a: () => 1 })).toBe(false);
    expect(isJsonValue({ a: Number.NaN })).toBe(false);
    expect(isJsonValue({ a: new Date() })).toBe(false);
    expect(isJsonValue({ a: undefined })).toBe(false);
  });
});

describe("the component view's address, part B", () => {
  it("keeps the panel, the code dock and the edits", () => {
    const props = encodeEdits({ title: "Hi" });
    expect(
      workshopSearch.parse({
        panel: "tokens",
        code: true,
        props,
        tokens: props,
      }),
    ).toEqual({ panel: "tokens", code: true, props, tokens: props });
  });

  it("drops a panel it hasn't, and edits that aren't base64url or are too long", () => {
    expect(
      workshopSearch.parse({
        panel: "styles",
        code: "yes",
        props: "a+b/c=",
        tokens: "x".repeat(workshopEditLimit + 1),
      }),
    ).toEqual({});
  });
});

describe("a live message, in the frame", () => {
  const message = (data: Partial<LiveMessage>) =>
    readLiveMessage({ source: "workshop", type: "live", tokens: [], ...data });

  it("takes well-formed tokens and drops any that could break out of a rule", () => {
    const { tokens: taken } = message({
      tokens: [
        { scope: "all", name: "--accent", value: "#e5484d" },
        { scope: "dark", name: "--fr-text", value: "oklch(0.7 0.1 200)" },
        { scope: "all", name: "--x", value: "red;}body{display:none" },
        { scope: "all", name: "--x", value: "</style><script>" },
        { scope: "all", name: "color", value: "red" },
        { scope: "everywhere", name: "--y", value: "1px" } as never,
        { scope: "all", name: "--z", value: "" },
      ],
    });
    expect(taken).toEqual([
      { scope: "all", name: "--accent", value: "#e5484d" },
      { scope: "dark", name: "--fr-text", value: "oklch(0.7 0.1 200)" },
    ]);
  });

  it("takes props that are plain data for a named state", () => {
    expect(
      message({ props: { state: "example", patch: { title: "Hi" } } }).props,
    ).toEqual({ state: "example", patch: { title: "Hi" }, fields: [] });
    expect(
      message({
        props: {
          state: "default",
          patch: {},
          fields: ["label", 3, "a b", "x".repeat(101)] as never,
        },
      }).props?.fields,
    ).toEqual(["label"]);
    expect(
      message({ props: { state: 1, patch: {} } as never }).props,
    ).toBeUndefined();
    expect(
      message({ props: { state: "a", patch: [] } as never }).props,
    ).toBeUndefined();
    expect(message({ tokens: "nope" as never }).tokens).toEqual([]);
  });

  it("takes the site's styles only when they're valid", () => {
    expect(message({ site: defaultSiteStyles }).site?.colors.length).toBe(
      defaultSiteStyles.colors.length,
    );
    expect(message({ site: { colors: "red" } as never }).site).toBeUndefined();
  });

  it("writes CSS that beats tokens.css in each theme", () => {
    expect(
      liveTokensCss([
        { scope: "all", name: "--accent", value: "#e5484d" },
        { scope: "light", name: "--fr-text", value: "#111" },
        { scope: "dark", name: "--fr-text", value: "#eee" },
        { scope: "all", name: "--bad", value: "a;b" },
      ]),
    ).toBe(
      ':root:root{--accent:#e5484d;}:root:not([data-theme="dark"]){--fr-text:#111;}:root:root[data-theme="dark"]{--fr-text:#eee;}',
    );
    expect(liveTokensCss([])).toBe("");
  });
});

describe("the UI kit's tokens", () => {
  it("are every custom property in tokens.css, grouped by its comments", () => {
    const declared = new Set(
      [...tokensCss.matchAll(/(--[\w-]+)\s*:/g)].map((match) => match[1]),
    );
    const listed = new Set(tokens.map((token) => token.name));
    expect(listed).toEqual(declared);
    const groups = tokenGroups(tokens).map((group) => group.name);
    expect(groups).toContain("Accent and status");
    expect(groups.at(-1)).toBe(themeGroup);
    expect(byName.get("--fr-tint")).toMatchObject({
      group: "Accent and status",
      light: "#09f",
    });
  });

  it("carry their dark values, and an alias edits the token it names", () => {
    expect(byName.get("--fr-text")).toMatchObject({
      light: "#666",
      dark: "#999",
    });
    const alias = tokens.find(
      (token) => token.theme && token.name === "--color-accent",
    );
    expect(alias).toMatchObject({ alias: "--accent", theme: true });
    if (!alias) return;
    expect(editTarget(alias, byName)?.name).toBe("--accent");
    const fixed = tokens.find((token) => token.theme && !token.alias);
    if (fixed) expect(editTarget(fixed, byName)).toBeNull();
  });

  it("are edited in the half of the edits their theme's value lives in", () => {
    const text = byName.get("--fr-text");
    const accent = byName.get("--accent");
    if (!text || !accent) throw new Error("missing tokens");
    expect(editSide(text, "dark")).toBe("d");
    expect(editSide(text, "light")).toBe("a");
    expect(editSide(accent, "dark")).toBe("a");
    const values = themeValues(tokens, "dark", { d: { "--fr-text": "#fff" } });
    expect(values.get("--fr-text")).toBe("#fff");
    expect(resolveValue("var(--fr-text)", values)).toBe("#fff");
    expect(resolveValue("var(--nope, 4px)", values)).toBe("4px");
  });

  it("get a colour picker, a number or text by their value", () => {
    expect(tokenKind("#09f")).toBe("color");
    expect(tokenKind("oklch(0.5 0.1 200)")).toBe("color");
    expect(tokenKind("12px")).toBe("length");
    expect(tokenKind("1.5")).toBe("number");
    expect(tokenKind("Inter, sans-serif")).toBe("text");
  });

  it("go to the frames in the right scope, and copy as only the changed lines", () => {
    const edits = {
      a: { "--accent": "#e5484d", "--fr-text": "#111", "--nope": "1px" },
      d: { "--fr-text": "#eee", "--accent": "#000" },
    };
    expect(liveTokens(tokens, edits)).toEqual([
      { scope: "all", name: "--accent", value: "#e5484d" },
      { scope: "light", name: "--fr-text", value: "#111" },
      { scope: "dark", name: "--fr-text", value: "#eee" },
    ]);
    const css = changedTokensCss(tokens, edits);
    expect(css).toBe(
      ':root {\n  --fr-text: #111;\n  --accent: #e5484d;\n}\n\n:root[data-theme="dark"] {\n  --fr-text: #eee;\n}\n',
    );
    expect(css).not.toContain("--nope");
    expect(changedTokensCss(tokens, {})).toBe("");
  });

  it("read edits from the address, dropping what's malformed", () => {
    expect(
      readTokenEdits({
        a: { "--accent": "#e5484d" },
        s: { primary: { l: "#123456" } },
      }),
    ).toEqual({
      a: { "--accent": "#e5484d" },
      s: { primary: { l: "#123456" } },
    });
    expect(readTokenEdits({ a: { "--accent": "red;}" } })).toEqual({});
    expect(readTokenEdits({ s: { primary: { l: "blue" } } })).toEqual({});
    expect(readTokenEdits(null)).toEqual({});
    expect(compactEdits({ a: {}, d: {}, s: { primary: {} } })).toBeNull();
    expect(compactEdits({ a: { "--accent": "#fff" }, s: {} })).toEqual({
      a: { "--accent": "#fff" },
    });
  });
});

describe("the site's colours", () => {
  it("take their edits by id, light and dark apart", () => {
    const [first, second] = defaultSiteStyles.colors;
    if (!first || !second) throw new Error("no colours");
    const edited = withSiteEdits(defaultSiteStyles, {
      [first.id]: { l: "#123456" },
      [second.id]: { d: "#abcdef" },
    });
    expect(edited.colors[0]).toMatchObject({
      light: "#123456",
      dark: first.dark,
    });
    expect(edited.colors[1]).toMatchObject({
      light: second.light,
      dark: "#abcdef",
    });
    expect(withSiteEdits(defaultSiteStyles, undefined)).toBe(defaultSiteStyles);
    expect(
      editCount({
        a: { "--accent": "#fff" },
        s: { [first.id]: { l: "#123456", d: "#000000" } },
      }),
    ).toBe(3);
  });
});

describe("the typed props form", () => {
  const declared: DesignProp[] = [
    {
      name: "variant",
      type: '"primary" | "secondary" | "ghost"',
      optional: true,
      values: ["primary", "secondary", "ghost"],
    },
    { name: "size", type: '"sm" | "md"', optional: true, values: ["sm", "md"] },
    { name: "block", type: "boolean | undefined", optional: true },
    { name: "label", type: "string", optional: true },
    { name: "count", type: "number", optional: true },
    { name: "onClick", type: "() => void", optional: true },
    { name: "style", type: "CSSProperties", optional: true },
  ];

  it("offers a field for each prop the state sets, by its value", () => {
    const fields = propFields(
      {
        variant: "secondary",
        children: "Save",
        loading: true,
        max: 4,
        items: [{ a: 1 }],
        icon: <svg />,
        onSelect: () => {},
      },
      declared,
    );
    expect(fields.slice(0, 7)).toEqual([
      {
        name: "variant",
        kind: "choice",
        values: ["primary", "secondary", "ghost"],
        unset: false,
      },
      { name: "children", kind: "text" },
      { name: "loading", kind: "switch" },
      { name: "max", kind: "number" },
      { name: "items", kind: "json" },
      { name: "icon", kind: "fixed", why: "Drawn by the workshop file" },
      {
        name: "onSelect",
        kind: "fixed",
        why: "Kept as the workshop file sets it",
      },
    ]);
  });

  it("then each simple prop the component declares and the state doesn't set", () => {
    const fields = propFields({ variant: "ghost" }, declared);
    expect(fields.map((field) => [field.name, field.kind])).toEqual([
      ["variant", "choice"],
      ["size", "choice"],
      ["block", "switch"],
      ["label", "text"],
      ["count", "number"],
    ]);
    expect(fields[1]).toMatchObject({ unset: true });
  });

  it("shows, and doesn't edit, what a frame never sets from a link", () => {
    const fields = propFields(
      { href: "/pricing", style: { color: "red" }, title: "Go" },
      declared,
    );
    expect(fields.slice(0, 3)).toEqual([
      { name: "href", kind: "fixed", why: "Kept as the workshop file sets it" },
      {
        name: "style",
        kind: "fixed",
        why: "Kept as the workshop file sets it",
      },
      { name: "title", kind: "text" },
    ]);
  });
});

describe("a props edit from a link, in the frame", () => {
  // Anyone can put an edit in a link to the component view.
  const attack = {
    children: null,
    dangerouslySetInnerHTML: { __html: "<img src=x onerror=alert(1)>" },
  };
  const button = workshopEntry("ui:Button")?.workshop;
  if (!button) throw new Error("Button has no workshop");
  const own = (button.states.default ?? {}) as Json;
  const buttonProps: DesignProp[] = [
    {
      name: "variant",
      type: '"primary" | "secondary"',
      optional: true,
      values: ["primary", "secondary"],
    },
    { name: "disabled", type: "boolean", optional: true },
    { name: "onClick", type: "() => void", optional: true },
  ];
  const fields = propFields(own, buttonProps)
    .filter((field) => field.kind !== "fixed")
    .map((field) => field.name);

  it("never sets HTML on the component", () => {
    // The address, the view's message and the frame, as they run.
    const taken = readLiveMessage({
      source: "workshop",
      type: "live",
      tokens: [],
      props: {
        state: "default",
        patch: decodeEdits(encodeEdits(attack)) ?? {},
        fields,
      },
    }).props;
    const patch = livePatch(
      taken?.patch ?? {},
      stateAllowed(own, taken?.fields),
    );
    expect(patch).toEqual({ children: null });
    const drawn = render(
      <WorkshopState
        entry={button}
        state="default"
        props={{ ...own, ...patch }}
      />,
    );
    expect(drawn.container.querySelector("img")).toBeNull();
    expect(drawn.container.querySelector("button")).not.toBeNull();
    drawn.unmount();
    // Spread as it came, it would have run.
    const unsafe = render(
      <WorkshopState
        entry={button}
        state="default"
        props={{ ...own, ...attack }}
      />,
    );
    expect(unsafe.container.querySelector("img[onerror]")).not.toBeNull();
    unsafe.unmount();
  });

  it("sets only the state's props and the simple ones the panel edits", () => {
    const allowed = stateAllowed(
      { children: "Save", variant: "primary", icon: <svg />, onClick() {} },
      ["disabled", "size"],
    );
    expect(allowed).toEqual({
      data: ["children", "variant"],
      simple: ["disabled", "size"],
    });
    expect(
      livePatch(
        {
          children: "Go",
          disabled: true,
          size: { nested: true },
          icon: "x",
          onClick: "alert(1)",
          title: "not offered",
        },
        allowed,
      ),
    ).toEqual({ children: "Go", disabled: true });
  });

  it("never sets a handler, React's own props, a style, an address or HTML", () => {
    for (const name of [
      "onClick",
      "onclick",
      "onError",
      "ref",
      "key",
      "style",
      "src",
      "srcSet",
      "srcDoc",
      "href",
      "xlinkHref",
      "action",
      "formAction",
      "dangerouslySetInnerHTML",
      "__proto__",
    ])
      expect(liveProp(name), name).toBe(false);
    for (const name of ["children", "variant", "title", "items"])
      expect(liveProp(name), name).toBe(true);
    const every = ["style", "href", "src", "onClick", "formAction", "ref"];
    expect(
      livePatch(
        {
          style: { color: "red" },
          href: "/x",
          src: "/y.png",
          onClick: "x",
          formAction: "/z",
          ref: "r",
        },
        { data: every, simple: every },
      ),
    ).toEqual({});
  });

  it("takes HTML and script addresses out at any depth", () => {
    const patch = JSON.parse(
      '{"items":[{"label":"Home","href":"/"},{"label":"Bad","href":"javascript:alert(1)"},{"label":"Sly","href":" java\\tscript:alert(1)"},{"label":"Deep","dangerouslySetInnerHTML":{"__html":"<b>x</b>"}}],"__proto__":{"polluted":true}}',
    ) as Json;
    const kept = livePatch(patch, { data: ["items", "__proto__"] });
    expect(kept).toEqual({
      items: [
        { label: "Home", href: "/" },
        { label: "Bad" },
        { label: "Sly" },
        { label: "Deep" },
      ],
    });
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
  });

  it("sets only a block's own fields, from its schema", () => {
    const own = blockProps("PageHero", "example");
    const fields = blockFields("PageHero", own);
    expect(fields).toEqual(expect.arrayContaining(["title", "text"]));
    expect(fields).not.toContain("style");
    expect(
      livePatch(
        {
          title: "New",
          style: { base: { hidden: true } },
          dangerouslySetInnerHTML: { __html: "<img src=x onerror=alert(1)>" },
          made: "up",
        },
        { data: fields },
      ),
    ).toEqual({ title: "New" });
  });
});

describe("token values", () => {
  it("are tidied as they're typed: a trailing ; goes, one that breaks out or loads a file is refused", () => {
    expect(tidyTokenValue("  #e5484d; ")).toEqual({ value: "#e5484d" });
    expect(tidyTokenValue("1rem;;")).toEqual({ value: "1rem" });
    expect(tidyTokenValue("")).toEqual({ value: "" });
    expect(tidyTokenValue('"Inter", sans-serif')).toEqual({
      value: '"Inter", sans-serif',
    });
    for (const typed of ["red;blue", "a\\b", "a}b", "<b>", "x".repeat(301)])
      expect(tidyTokenValue(typed), typed).toHaveProperty("error");
    for (const typed of [
      "url(https://example.com/x.png)",
      "URL( x )",
      'image-set("x.png" 1x)',
      "cross-fade(a, b)",
    ])
      expect(tidyTokenValue(typed), typed).toEqual({
        error: "Can't load a file (url)",
      });
  });

  it("from a link never load a file in the frames", () => {
    expect(isSafeTokenValue("url(https://example.com/x.png)")).toBe(false);
    expect(isSafeTokenValue("#fff")).toBe(true);
    const { tokens: taken } = readLiveMessage({
      source: "workshop",
      type: "live",
      tokens: [
        { scope: "all", name: "--accent", value: "#e5484d" },
        { scope: "all", name: "--bg", value: "url(https://example.com/x)" },
      ],
    });
    expect(taken.map((token) => token.name)).toEqual(["--accent"]);
    expect(
      liveTokensCss([
        { scope: "all", name: "--bg", value: "url(https://example.com/x)" },
      ]),
    ).toBe("");
  });

  it("from the address are read one by one: a bad one drops alone", () => {
    expect(
      readTokenEdits({
        a: {
          "--accent": "#e5484d",
          "--fr-radius": "6px;",
          "--fr-text": "a\\b",
          "--bg": "url(https://example.com/x.png)",
          nope: "1px",
        },
        d: { "--accent": "#ff0000", "--fr-text": 3 },
        s: {
          primary: { l: "#123456", d: "blue" },
          secondary: { l: "nope" },
          ["x".repeat(61)]: { l: "#000000" },
        },
      }),
    ).toEqual({
      a: { "--accent": "#e5484d" },
      d: { "--accent": "#ff0000" },
      s: { primary: { l: "#123456" } },
    });
    expect(readTokenEdits({ a: "nope", s: [] } as never)).toEqual({});
  });
});
