// @vitest-environment node
/*
 * A form's layout in the server render (PRD 87, part B): the blocks laid
 * out between its fields (a heading, an image, columns of text) are in the
 * page's HTML in their places, with their layer styles in the head; the
 * fields are the form's own questions, in the definition's order; only the
 * first step shows; and a form without a layout shows its fields as today.
 */
import {
  compileStyles,
  defaultFormSettings,
  type FormDefinition,
  type FormLayout,
  layoutFromDefinition,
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
      title: "About you",
      fields: [
        { id: "fname", key: "name", type: "text", label: "Your name" },
        {
          id: "femail",
          key: "email",
          type: "email",
          label: "Your email",
          width: "half",
        },
      ],
    },
    {
      id: "s2",
      title: "Your visit",
      fields: [{ id: "fday", key: "day", type: "date", label: "Which day" }],
    },
  ],
  settings: { ...defaultFormSettings, nextLabel: "Onwards" },
};

const teal: Styles = { desktop: { color: "#0f766e", fontSize: 28 } };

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

const photoId = "b".repeat(32);
const photo = {
  width: 1200,
  height: 800,
  alt: "The venue from the street",
  focus: null,
  placeholder: null,
  color: null,
  src: `/media/${photoId}/1280.webp?v=r1`,
  srcset: [320, 640, 1280]
    .map((width) => `/media/${photoId}/${width}.webp?v=r1 ${width}w`)
    .join(", "),
};

/**
 * The plain layout with a styled heading first, an image after the name,
 * two columns of text after the email, and a note on the second step.
 */
function designed(): FormLayout {
  const layout = structuredClone(
    layoutFromDefinition(definition),
  ) as unknown as PageContent;
  const first = layout["step-s1"];
  const second = layout["step-s2"];
  if (!first || !second) throw new Error("No steps");
  Object.assign(layout, {
    lead: node(
      "Heading",
      { text: "Tell us who's coming", level: 2, style: teal },
      "step-s1",
    ),
    photo: node("Image", { src: `/media/${photoId}/original.jpg` }, "step-s1"),
    cols: node(
      "Stack",
      { style: { desktop: { flexDirection: "row", gap: 24 } } },
      "step-s1",
      ["left", "right"],
    ),
    left: node("Text", { text: "Doors open at nine." }, "cols"),
    right: node("Text", { text: "Parking is free." }, "cols"),
    later: node("Text", { text: "Only on weekdays." }, "step-s2"),
  });
  first.nodes = ["lead", "field-fname", "photo", "field-femail", "cols"];
  second.nodes = ["later", "field-fday"];
  return layout as unknown as FormLayout;
}

async function renderWith(
  form: Partial<PublicForm>,
  media?: Record<string, typeof photo>,
) {
  return render({
    url: "/visit",
    origin: "https://example.com",
    fetch: async (url: string) => {
      const parsed = new URL(url, "http://ssr.local");
      if (parsed.pathname === "/api/pages")
        return Response.json({
          page: {
            slug: "visit",
            title: "Visit",
            description: "",
            content: {
              ROOT: node("Page", {}, null, ["form"]),
              form: node(
                "Form",
                { formId: "form_layout", title: "Book a visit" },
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
      if (parsed.pathname === "/api/forms/form_layout")
        return Response.json({
          id: "form_layout",
          slug: "visit",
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

/** Where each text first appears in the HTML. */
const order = (html: string, texts: string[]) =>
  texts.map((text) => html.indexOf(text));

describe("a form's layout in the server render", () => {
  it("puts the blocks between the fields in their places, styles intact", async () => {
    const { html, css, status } = await renderWith(
      { layout: designed() },
      { [photoId]: photo },
    );
    expect(status).toBe(200);
    const at = order(html, [
      "Tell us who&#x27;s coming",
      "Your name",
      photo.alt,
      "Your email",
      "Doors open at nine.",
      "Parking is free.",
      "Onwards",
    ]);
    expect(at.every((index) => index >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    // The heading keeps its layer style; the image its library sizes.
    const name = classOf(html, css, teal);
    expect(name).not.toBe("");
    expect(html).toMatch(new RegExp(`<h2[^>]*class="[^"]*\\b${name}\\b`));
    const image = html.match(/<img[^>]*\/media\/b{32}[^>]*>/)?.[0] ?? "";
    expect(image).toMatch(/srcset="[^"]*640\.webp\?v=r1 640w/i);
    // Fields are the form's own controls, with their widths.
    expect(html).toMatch(/data-width="half"[^>]*data-key="email"/);
    expect(html).toMatch(/<input[^>]*name="name"/);
    // Only the first step shows.
    expect(html).not.toContain("Only on weekdays.");
    expect(html).not.toContain("Which day");
  }, 30_000);

  it("shows the fields as the definition lists them without a layout", async () => {
    const { html } = await renderWith({ layout: null });
    expect(html).toContain("Your name");
    expect(html).toContain("Your email");
    expect(html).toContain("Onwards");
    expect(html).not.toContain("Tell us who&#x27;s coming");
    const at = order(html, ["Your name", "Your email"]);
    expect(at[0]).toBeLessThan(at[1] as number);
  });
});
