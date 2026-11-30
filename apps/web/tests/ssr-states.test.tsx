// @vitest-environment node
/*
 * Hover and pressed states, transitions and scroll effects in the server
 * render (PRD 79, part B). All of it is CSS in the page's head, under the
 * same class names the browser computes, so nothing changes on hydration
 * and no script runs for it. Hover is for fine pointers and keyboard focus,
 * pressed is :active, moves and scroll effects wait for
 * prefers-reduced-motion: no-preference, and scroll effects for browsers
 * with scroll-driven animations.
 */
import {
  compileStyles,
  type PageComponentName,
  type PageContent,
  type Styles,
  starterPageContent,
} from "@repo/contracts";
import { beforeAll, describe, expect, it } from "vitest";
import { render } from "../src/entry-server";

const now = "2026-11-30T10:00:00.000Z";
const buttonStyle: Styles = {
  desktop: { background: "rgb(255, 255, 255)" },
  hover: { background: "rgb(0, 0, 0)", scale: 1.05 },
  pressed: { scale: 0.97 },
  transition: { duration: 0.2, easing: "spring" },
};
const cardStyle: Styles = {
  desktop: { padding: 24 },
  scroll: { type: "transform", from: { x: -120, opacity: 0 }, range: "enter" },
};

function content(): PageContent {
  const page = starterPageContent("States");
  const add = (
    id: string,
    name: PageComponentName,
    props: Record<string, unknown>,
    parent: string,
  ) => {
    page[id] = {
      type: { resolvedName: name },
      isCanvas: name === "Stack",
      props,
      displayName: name,
      custom: {},
      hidden: false,
      nodes: [],
      linkedNodes: {},
      parent,
    };
    page[parent]?.nodes.push(id);
  };
  add(
    "go",
    "Button",
    { label: "Start", href: "/pricing", variant: "accent", style: buttonStyle },
    "hero",
  );
  add("slide", "Stack", { style: cardStyle }, "hero");
  add(
    "plain",
    "Text",
    { text: "Plain", style: { desktop: { gap: 8 } } },
    "hero",
  );
  return page;
}

let html = "";
let css = "";
beforeAll(async () => {
  ({ html, css } = await render({
    url: "/states",
    origin: "https://example.com",
    fetch: async (url: string) => {
      const parsed = new URL(url, "http://ssr.local");
      if (parsed.pathname === "/api/pages")
        return Response.json({
          page: {
            slug: "states",
            title: "States",
            description: "",
            content: content(),
            publishedAt: now,
          },
          header: null,
          footer: null,
          experiments: [],
          personalised: false,
        });
      return Response.json({ error: "Not found" }, { status: 404 });
    },
  }));
});

/**
 * The class in the page whose CSS in the head is exactly what these styles
 * compile to for visitors (what the browser compiles them to as well).
 */
const classOf = (styles: Styles) =>
  html
    .match(/\blp-[a-z0-9]+\b/g)
    ?.find((name) => css.includes(compileStyles(styles, `.${name}`))) ?? "";

describe("states and scroll effects in the server render", () => {
  it("puts the button's states in the head under its class", () => {
    const name = classOf(buttonStyle);
    expect(name).not.toBe("");
    expect(html).toMatch(new RegExp(`<a[^>]*class="[^"]*\\b${name}\\b`));
    expect(css).toContain(
      `@media (hover: hover) and (pointer: fine){.${name}:hover{background:rgb(0, 0, 0);}}`,
    );
    expect(css).toContain(`.${name}:focus-visible{background:rgb(0, 0, 0);}`);
    expect(css).toContain(
      `@media (prefers-reduced-motion: no-preference){@media (hover: hover) and (pointer: fine){.${name}:hover{scale:1.05;}}.${name}:focus-visible{scale:1.05;}.${name}:active{scale:0.97;}}`,
    );
    expect(css).toMatch(
      new RegExp(
        `\\.${name}\\{transition:[^}]*background-color 0\\.2s cubic-bezier`,
      ),
    );
    expect(css).toMatch(/transition:[^;]*scale 0\.2s linear\(/);
  });

  it("runs the card's scroll effect on its view timeline, only where it can", () => {
    const name = classOf(cardStyle);
    expect(name).not.toBe("");
    expect(css).toContain(
      `@media (prefers-reduced-motion: no-preference){@supports (animation-timeline: view()){.${name}{animation:${name}-scroll linear both;animation-composition:add;animation-duration:auto;animation-timeline:view();animation-range:entry 0% entry 100%;}`,
    );
    expect(css).toContain(`.site:has(.${name}){overflow-x:clip;}`);
    expect(css).toContain(
      `@keyframes ${name}-scroll{from{transform:translate(-120px, 0px) rotate(0deg) scale(1);filter:opacity(0);}to{transform:translate(0px, 0px) rotate(0deg) scale(1);filter:opacity(1);}}`,
    );
  });

  it("adds nothing for a layer without states or effects", () => {
    expect(css).not.toMatch(/\{gap:8px;\}[^@]*transition/);
    expect(css.match(/animation-timeline:view\(\);/g)).toHaveLength(1);
    expect(html).not.toContain("animation-timeline");
  });
});
