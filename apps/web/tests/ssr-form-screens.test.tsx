// @vitest-environment node
/*
 * A form's designed screens in the server render (PRD 87, part A): a closed
 * form, or one over its daily cap, puts its Closed screen in the HTML with
 * its layer styles in the head; an existing form with no designed screen
 * shows its old closed message; an open form shows its fields. A library
 * image on a screen gets its sizes from the page's media, as a page's does.
 */
import {
  compileStyles,
  defaultFormScreen,
  defaultFormSettings,
  type FormDefinition,
  type FormScreens,
  type PageContent,
  type PublicForm,
  type Styles,
} from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { render } from "../src/entry-server";

const now = "2026-11-30T10:00:00.000Z";

const definition: FormDefinition = {
  steps: [
    {
      id: "s1",
      fields: [{ id: "fname", key: "name", type: "text", label: "Your name" }],
    },
  ],
  settings: {
    ...defaultFormSettings,
    submitLabel: "Send it over",
    closedMessage: "We stopped taking entries on Friday.",
  },
};

const pink: Styles = { desktop: { color: "#e0157a", fontSize: 30 } };

/** A Closed screen with a styled heading of its own. */
function designedClosed(): PageContent {
  const screen = defaultFormScreen("closed", definition.settings);
  const heading = Object.values(screen).find((node) => node.props.tag === "h3");
  if (!heading) throw new Error("No heading");
  heading.props = {
    ...heading.props,
    text: "Entries are closed for this year",
    style: pink,
  };
  return screen;
}

const node = (
  resolvedName: string,
  props: Record<string, unknown>,
  parent: string | null,
  nodes: string[] = [],
) => ({
  type: { resolvedName },
  isCanvas: nodes.length > 0 || parent === null,
  props,
  displayName: resolvedName,
  custom: {},
  hidden: false,
  nodes,
  linkedNodes: {},
  parent,
});

const photoId = "a".repeat(32);
const photo = {
  width: 1600,
  height: 900,
  alt: "Our stand at the fair",
  focus: null,
  placeholder: null,
  color: null,
  src: `/media/${photoId}/1280.webp?v=r1`,
  srcset: [320, 640, 1280]
    .map((width) => `/media/${photoId}/${width}.webp?v=r1 ${width}w`)
    .join(", "),
};

async function renderWith(
  form: Partial<PublicForm>,
  media?: Record<string, typeof photo>,
) {
  return render({
    url: "/enter",
    origin: "https://example.com",
    fetch: async (url: string) => {
      const parsed = new URL(url, "http://ssr.local");
      if (parsed.pathname === "/api/pages")
        return Response.json({
          page: {
            slug: "enter",
            title: "Enter",
            description: "",
            content: {
              ROOT: node("Page", {}, null, ["form"]),
              form: node(
                "Form",
                { formId: "form_screens", title: "Enter the draw" },
                "ROOT",
              ),
            },
            publishedAt: now,
          },
          header: null,
          footer: null,
          experiments: [],
          personalised: false,
          ...(media ? { media } : {}),
        });
      if (parsed.pathname === "/api/forms/form_screens")
        return Response.json({
          id: "form_screens",
          slug: "enter",
          status: "live",
          definition,
          screens: {},
          layout: null,
          full: false,
          turnstileSiteKey: null,
          ...form,
        } satisfies PublicForm);
      return Response.json({ error: "Not found" }, { status: 404 });
    },
  });
}

/** The class whose CSS in the head is what these styles compile to. */
const classOf = (html: string, css: string, styles: Styles) =>
  html
    .match(/\blp-[a-z0-9]+\b/g)
    ?.find((name) => css.includes(compileStyles(styles, `.${name}`))) ?? "";

describe("form screens in the server render", () => {
  it("puts a closed form's designed Closed screen in the page, styles intact", async () => {
    const screens: FormScreens = { closed: designedClosed() };
    const { html, css, status } = await renderWith({
      status: "closed",
      screens,
    });
    expect(status).toBe(200);
    expect(html).toContain("Entries are closed for this year");
    expect(html).toContain('data-screen="closed"');
    expect(html).not.toContain("Send it over");
    const name = classOf(html, css, pink);
    expect(name).not.toBe("");
    expect(html).toMatch(new RegExp(`<h3[^>]*class="[^"]*\\b${name}\\b`));
  }, 30_000);

  it("gives a library image on a screen its sizes from the page's media", async () => {
    const screen = designedClosed();
    const root = screen.ROOT;
    if (!root) throw new Error("No root");
    root.nodes.push("photo");
    screen.photo = {
      ...node(
        "Image",
        { src: `/media/${photoId}/original.jpg`, alt: "" },
        "ROOT",
      ),
      type: { resolvedName: "Image" },
    };
    const { html } = await renderWith(
      { status: "closed", screens: { closed: screen } },
      { [photoId]: photo },
    );
    const tag = html.match(/<img[^>]*\/media\/a{32}[^>]*>/)?.[0] ?? "";
    expect(tag).toMatch(/srcset="[^"]*320\.webp\?v=r1 320w/i);
    expect(tag).toContain('width="1600"');
    expect(tag).toContain(`alt="${photo.alt}"`);
  });

  it("shows the old closed message when no screen was designed", async () => {
    const { html } = await renderWith({ status: "closed", screens: {} });
    expect(html).toContain("We stopped taking entries on Friday.");
    expect(html).toContain("This form is closed");
    expect(html).not.toContain("Send it over");
  });

  it("shows the Closed screen while a live form is over its daily cap", async () => {
    const { html } = await renderWith({ full: true });
    expect(html).toContain('data-screen="closed"');
    expect(html).toContain("We stopped taking entries on Friday.");
    expect(html).not.toContain("Send it over");
  });

  it("shows an open form's fields, not its screens", async () => {
    const { html } = await renderWith({
      screens: { closed: designedClosed() },
    });
    expect(html).toContain("Send it over");
    expect(html).toContain("Your name");
    expect(html).not.toContain("data-screen=");
  });
});
