/*
 * Which fields a content editor's panel shows (PRD 83, part B): a field
 * shows when the server takes its changes, from the layer's content paths,
 * and never a choice, number, toggle, link address or code.
 */
import { contentPaths } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { contentShown, type Field } from "../src/features/site/kit/fields";
import { resolver } from "../src/features/site/resolver";

const paths = [
  "heading",
  "body",
  "cta.label",
  "image.src",
  "image.alt",
  "logo",
  "items.*.title",
  "items.*.photo.src",
];
const make = () => ({});

describe("a content editor's panel fields", () => {
  it("shows text and Markdown on a content path", () => {
    const heading: Field = { type: "text", key: "heading", label: "Heading" };
    const body: Field = { type: "markdown", key: "body", label: "Body" };
    expect(contentShown(heading, "heading", paths, {})).toBe(true);
    expect(contentShown(body, "body", paths, {})).toBe(true);
    const tag: Field = { type: "text", key: "tag", label: "Tag" };
    expect(contentShown(tag, "tag", paths, {})).toBe(false);
  });

  it("shows a link for its label, never its address alone", () => {
    const cta: Field = { type: "link", key: "cta", label: "Button" };
    expect(contentShown(cta, "cta", paths, {})).toBe(true);
    const other: Field = { type: "link", key: "more", label: "More" };
    expect(contentShown(other, "more", paths, {})).toBe(false);
    const href: Field = { type: "href", key: "cta.href", label: "Link" };
    expect(contentShown(href, "cta.href", paths, {})).toBe(false);
  });

  it("shows a picture where there is one, and never adds an optional one", () => {
    const image: Field = { type: "image", key: "image", label: "Image" };
    expect(contentShown(image, "image", paths, {})).toBe(true);
    const optional: Field = { ...image, optional: true };
    expect(contentShown(optional, "image", paths, {})).toBe(false);
    expect(
      contentShown(optional, "image", paths, { image: { src: "/a.png" } }),
    ).toBe(true);
    // A component's image prop is its address alone.
    const logo: Field = {
      type: "image",
      key: "logo",
      label: "Logo",
      srcOnly: true,
    };
    expect(contentShown(logo, "logo", paths, {})).toBe(true);
  });

  it("shows a list whose items have words, while it has items", () => {
    const items: Field = {
      type: "list",
      key: "items",
      label: "Items",
      make,
      fields: [{ type: "text", key: "title", label: "Title" }],
    };
    expect(
      contentShown(items, "items", paths, { items: [{ title: "One" }] }),
    ).toBe(true);
    expect(contentShown(items, "items", paths, { items: [] })).toBe(false);
    expect(contentShown(items, "items", paths, {})).toBe(false);
    const other: Field = { ...items, key: "links" };
    expect(contentShown(other, "links", paths, { links: [{}] })).toBe(false);
    // An item's own fields are checked at their place in the list.
    const title: Field = { type: "text", key: "title", label: "Title" };
    expect(contentShown(title, "items.0.title", paths, {})).toBe(true);
    const photo: Field = { type: "image", key: "photo", label: "Photo" };
    expect(contentShown(photo, "items.2.photo", paths, {})).toBe(true);
  });

  it("never shows settings, whatever their key", () => {
    const everything = ["heading", "body", "image.src", "logo"];
    const settings: Field[] = [
      { type: "choice", key: "heading", label: "Size", options: [] },
      { type: "number", key: "body", label: "Columns" },
      { type: "toggle", key: "heading", label: "Show" },
      { type: "icon", key: "logo", label: "Icon" },
      { type: "code", key: "body", label: "Code", max: 10 },
      { type: "form", key: "heading", label: "Form" },
    ];
    for (const field of settings)
      expect(contentShown(field, field.key, everything, {})).toBe(false);
  });

  it("shows only words and pictures for every site block in the registry", () => {
    const kinds = new Set(["text", "markdown", "link", "image", "list"]);
    let shown = 0;
    for (const [name, block] of Object.entries(resolver)) {
      const fields = (block as { schema?: { fields?: Field[] } }).schema
        ?.fields;
      if (!fields) continue;
      const blockPaths = contentPaths({
        type: { resolvedName: name },
        props: {},
      });
      for (const field of fields) {
        // Filled, so a list or optional picture can show.
        const props = { [field.key]: field.type === "list" ? [{}] : {} };
        if (!contentShown(field, field.key, blockPaths, props)) continue;
        shown += 1;
        expect(kinds, `${name}.${field.key}`).toContain(field.type);
      }
    }
    expect(shown).toBeGreaterThan(20);
  });
});
